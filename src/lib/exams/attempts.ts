import { randomUUID } from 'node:crypto'
import {
  fail, readClock, recordChange, runChange, type Change, type ChangeContext, type Outcome,
} from '@/lib/academics/change'
import * as rows from '@/lib/db/queries/exam-attempts'
import type { Choice, LockedAttempt } from '@/lib/db/queries/exam-attempts'
import { studentQuestions, type StudentQuestion } from '@/lib/db/queries/exam-view'
import { ownExam } from '@/lib/db/queries/own-exams'
import { formatDate, formatTime } from '@/lib/i18n'
import { shareExam } from './access'
import { contentTag, inOrder, shuffled } from './attempt-rules'
import { checkIntroAnswers, type IntroAnswerInput } from './intro-answers'
import { resultsFrom } from './rules'

// What a student does in an exam. Lock order: the user, the exam (FOR SHARE), the attempts of this student. So students
// never wait for each other, and a change of the exam waits for all of them (§5 of the design).

export type { Choice }
/** `added` and `corrected`: after this attempt started (8.2, 8.4) */
export type Shown = StudentQuestion & { added: boolean; corrected: boolean }

/** What the page of the exam gets from the server */
export type AttemptState = Running | Ended | { state: 'CANCELLED' } | { state: 'OTHER_PAGE' }

type Running = {
  state: 'RUNNING'
  /** Milliseconds until the deadline, because the clock of the device can be wrong (3.3) */
  left: number
  /** Only for the text of 8.6 */
  endsAt: string
  /** The sign of the content. The page sends it back, and gets `questions` only when it is an old one (8.1) */
  tag: string
  questions?: Shown[]
  /** Only for a page that was just opened (6.5) */
  page?: number
  answers?: Choice[]
  /** Saved answers that are newer than what the page sent (6.6) */
  newer?: Choice[]
}
type Ended = {
  state: 'ENDED'
  by: 'SUBMITTED' | 'TIME' | 'REPLACED' | 'WITHDRAWN'
  at: string
  /** How many of the choices in this request are not saved (7.7) */
  lost: number
  /** 7.9, with the times that the exam has now. Null: the moment has passed. The page of the exam says the same */
  resultFrom: string | null
}

/** `arrivedAt`: when the whole request had reached the server. It decides what is late, not the wait for a lock (3.2) */
type Arrival = { arrivedAt: Date }

type Place = { id: string; examId: string; offeringId: string; makeupId: string | null }
/** 16.2 */
const idsOf = ({ id, examId, offeringId, makeupId }: Place) => ({
  attemptId: id, examId, offeringId, ...(makeupId && { makeupId }),
})

// ---- Start (Requirements 2, 9 and 18) ----

export function startAttempt(
  ctx: ChangeContext,
  input: Arrival & { examId: string; intro: IntroAnswerInput[] }
): Promise<Outcome<{ attemptId: string }>> {
  return runChange(ctx, async (c) => {
    if (c.role !== 'STUDENT') return fail('auth.actionForbidden')
    const studentId = c.actorId!
    // From here nobody changes the exam, its questions, makeup exams or questions before the exam (2.9)
    await shareExam(c, input.examId)
    await rows.lockOwnAttempts(c.tx, input.examId, studentId)
    readClock(c)

    const own = await ownExam(c.tx, studentId, input.examId, c.now)
    if (!own) return fail('auth.forbidden')
    const { id: examId, offeringId, makeupId } = own
    if (own.hereId) {
      if (own.hereId !== own.runningId) {
        return fail(own.lastEndKind === 'SUBMITTED' ? 'examTaking.alreadySent' : 'examTaking.attemptOver')
      }
      return { success: true, data: { attemptId: own.hereId } }
    }
    if (own.startsAt > input.arrivedAt) {
      const params = { date: formatDate(own.startsAt), time: formatTime(own.startsAt) }
      return { ...fail('examTaking.notStarted'), params }
    }
    if (!own.canStart) return fail('examTaking.over')

    const intro = checkIntroAnswers(await rows.currentIntro(c.tx, examId), input.intro)
    if (!intro.success) return intro

    const { questionIds, shuffleQuestions, shuffleOptions } = await rows.findStartOrder(c.tx, examId)
    const id = randomUUID()
    const deadline = Math.min(c.now.getTime() + own.durationMinutes * 60_000, own.endsAt.getTime()) // 3.1
    const isNew = await rows.insertAttempt(c.tx, {
      id, examId, studentId, makeupId,
      enrollmentId: own.enrollmentId,
      startedAt: c.now,
      endsAt: new Date(deadline),
      endsSetAt: c.now,
      questionOrder: shuffleQuestions ? shuffled(questionIds) : questionIds,
      optionSeed: shuffleOptions ? randomUUID() : null,
    })
    if (!isNew) {
      // The same start on another connection was faster (2.7)
      const first = await rows.findAttemptIn(c.tx, { examId, studentId, makeupId })
      return { success: true, data: { attemptId: first!.id } }
    }
    await rows.insertIntroAnswers(c.tx, id, intro.data)
    // Only the start of a makeup exam can find one (9.3)
    const endedAttemptId = await rows.replaceRunning(c.tx, { examId, studentId, newId: id, now: c.now })
    const details = { ...idsOf({ id, examId, offeringId, makeupId }), ...(endedAttemptId && { endedAttemptId }) }
    await recordChange(c, [{ action: 'exam_attempt_started', details }])
    return { success: true, data: { attemptId: id } }
  }, null)
}

// ---- The page in use (6.5, 6.7) ----

/** Makes this page the one that may save, and gives it everything that it needs to work without a connection (4.1) */
export function openAttempt(
  ctx: ChangeContext,
  { attemptId, arrivedAt }: Arrival & { attemptId: string }
): Promise<Outcome<AttemptState>> {
  return runChange<AttemptState>(ctx, async (c) => {
    const { stop, attempt, over } = await enter(c, attemptId, arrivedAt)
    if (stop) return stop
    if (over) return { success: true, data: over }
    const page = attempt.pageNumber + 1
    await rows.setPageNumber(c.tx, attempt.id, page)
    const answers = await rows.findAnswers(c.tx, attempt.id)
    return { success: true, data: { ...(await running(c, attempt, arrivedAt, null)), page, answers } }
  }, null)
}

// ---- Saving and submitting (Requirements 3, 5 and 7) ----

type SaveInput = Arrival & { attemptId: string; page: number; tag: string; choices: Choice[]; submit: boolean }

/**
 * `submit` ends the attempt in the same change (7.3). Without choices it only asks for the state (8.1).
 * It never reads the correct answers and calculates no points, so right and wrong take the same time (13.3).
 */
export function saveAnswers(
  ctx: ChangeContext,
  { attemptId, arrivedAt, page, tag, choices, submit }: SaveInput
): Promise<Outcome<AttemptState>> {
  return runChange<AttemptState>(ctx, async (c) => {
    const { stop, attempt, over } = await enter(c, attemptId, arrivedAt)
    if (stop) return stop
    if (over?.state === 'CANCELLED') return { success: true, data: over }

    // 5.6. The keys 1 to 4 belong to every question, so the schema of the route has checked the option
    const known = await rows.findKnown(c.tx, attempt.examId, choices.map(([question]) => question))
    const tooNew = choices.some(([, , fromPage]) => fromPage > attempt.pageNumber)
    if (known.length !== choices.length || tooNew) return fail('auth.actionForbidden')
    const inside = new Set(known.filter((q) => q.state === 'IN').map((q) => q.id))
    const wanted = choices.filter(([question]) => inside.has(question)) // A removed question is only left out

    if (over) {
      const lost = wanted.length - (await rows.countSaved(c.tx, attempt.id, wanted))
      return { success: true, data: { ...over, lost } }
    }
    if (page !== attempt.pageNumber) return { success: true, data: { state: 'OTHER_PAGE' } }

    const newer = await save(c, attempt, wanted, arrivedAt)
    if (submit) {
      const endsAt = await rows.submitAttempt(c.tx, attempt.id, arrivedAt, c.now)
      await recordChange(c, [{ action: 'exam_attempt_submitted', details: idsOf(attempt) }])
      return { success: true, data: await ended(c, attempt.examId, 'SUBMITTED', endsAt) }
    }
    const state = await running(c, attempt, arrivedAt, tag)
    return { success: true, data: { ...state, ...(newer.length > 0 && { newer }) } }
  }, null)
}

/** Returns the saved answers that are newer than what was sent */
async function save(c: Change, attempt: LockedAttempt, choices: Choice[], arrivedAt: Date): Promise<Choice[]> {
  if (choices.length === 0) return []
  const written = await rows.writeAnswers(c.tx, attempt, choices, arrivedAt)
  if (written === choices.length) return []
  const sent = new Map(choices.map((choice) => [choice[0], choice]))
  const saved = await rows.findAnswers(c.tx, attempt.id, [...sent.keys()])
  return saved.filter(([question, , page, place]) => {
    const [, , sentPage, sentPlace] = sent.get(question)!
    return page !== sentPage || place !== sentPlace
  })
}

// ---- The beginning and the answer of both ----

type Entered =
  | { stop: Outcome<never>; attempt?: undefined; over?: undefined }
  /** `over`: why the attempt does not run (3.6, 8.7) */
  | { stop: null; attempt: LockedAttempt; over: Ended | { state: 'CANCELLED' } | null }

/** Until the end of this transaction nobody can change the exam or end the attempt */
async function enter(c: Change, attemptId: string, arrivedAt: Date): Promise<Entered> {
  if (c.role !== 'STUDENT') return { stop: fail('auth.actionForbidden') }
  const studentId = c.actorId!
  const found = await rows.findOwnAttempt(c.tx, attemptId, studentId)
  if (!found) return { stop: fail('auth.forbidden') } // The same for an unknown ID (14.3)
  await shareExam(c, found.examId)
  const attempt = await rows.lockAttempt(c.tx, attemptId, studentId)
  readClock(c)
  if (!attempt.allowed) return { stop: fail('auth.forbidden') } // 8.9
  const { endKind, endsAt, cancelled } = attempt
  if (endKind !== null || arrivedAt >= endsAt) {
    return { stop: null, attempt, over: await ended(c, attempt.examId, endKind ?? 'TIME', endsAt) }
  }
  return { stop: null, attempt, over: cancelled ? { state: 'CANCELLED' } : null }
}

async function ended(c: Change, examId: string, by: Ended['by'], at: Date): Promise<Ended> {
  const exam = await ownExam(c.tx, c.actorId!, examId, c.now)
  const from = exam && resultsFrom(exam)
  return { state: 'ENDED', by, at: at.toISOString(), lost: 0, resultFrom: from && from > c.now ? from.toISOString() : null }
}

async function running(c: Change, attempt: LockedAttempt, arrivedAt: Date, seenTag: string | null): Promise<Running> {
  const { examId, startedAt, endsAt } = attempt
  const content = await rows.findContent(c.tx, examId)
  const tag = contentTag(content.map((q) => ({ ...q, points: q.points.toString() })))
  const now = Math.max(arrivedAt.getTime(), c.clock().getTime())
  const left = Math.max(0, endsAt.getTime() - now)
  const state = { state: 'RUNNING' as const, left, endsAt: endsAt.toISOString(), tag }
  if (tag === seenTag) return state

  const facts = new Map(content.map((q) => [q.id, q]))
  const questions = (await studentQuestions(c.tx, examId)).map((q) => ({ ...q, addedAt: facts.get(q.id)!.addedAt }))
  const isCorrected = (id: string) => (facts.get(id)!.textCorrectedAt ?? startedAt) > startedAt
  return { ...state, questions: inOrder(attempt, questions).map((q) => ({ ...q, corrected: isCorrected(q.id) })) }
}
