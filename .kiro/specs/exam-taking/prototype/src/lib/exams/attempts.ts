import { randomUUID } from 'node:crypto'
import { Prisma } from '@/generated/prisma/client'
import { fail, recordChange, runChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { studentQuestions, type StudentQuestion } from '@/lib/db/queries/exam-view'
import { inOffering, ownExam } from '@/lib/db/queries/own-exams'
import { formatDate, formatTime } from '@/lib/i18n'
import { shareExam } from './access'
import { contentTag, inOrder, shuffled } from './attempt-rules'
import { checkIntroAnswers, type IntroAnswerInput } from './intro-answers'

// Lock order: exam (FOR SHARE), attempt. A start, a save and a submission change only rows of this one student,
// so 500 students do not wait for each other, and every change of the exam waits for all of them (§5).

type Shown = StudentQuestion & { added: boolean; corrected: boolean }
/** [question, option, page, place]: the page and the place in it say which of two choices is newer (6.6) */
export type Choice = [questionId: string, optionKey: number, page: number, place: number]
export type AttemptState =
  | {
      state: 'RUNNING'
      /** Milliseconds until the deadline. Never a time of the day, because the clock of the device can be wrong (3.3) */
      left: number; endsAt: string; tag: string
      /** Only when `tag` is not what the page has (8.1) */
      questions?: Shown[]
      /** Only for a page that was just opened (6.5) */
      page?: number; answers?: Choice[]
      /** Saved answers that are newer than what the page sent (6.6) */
      newer?: Choice[]
    }
  /** `lost`: how many of the choices in this request are not saved (7.7) */
  | { state: 'ENDED'; by: 'SUBMITTED' | 'TIME' | 'REPLACED' | 'WITHDRAWN'; at: string; lost: number }
  | { state: 'CANCELLED' } | { state: 'OTHER_PAGE' }

type Locked = {
  id: string; examId: string; offeringId: string; makeupId: string | null; startedAt: Date; endsAt: Date
  endKind: 'SUBMITTED' | 'REPLACED' | 'WITHDRAWN' | null; pageNumber: number; loginAt: Date | null
  questionOrder: string[]; optionSeed: string | null; cancelled: boolean; allowed: boolean
}
const ids = (a: { id: string; examId: string; offeringId: string; makeupId: string | null }) =>
  ({ attemptId: a.id, examId: a.examId, offeringId: a.offeringId, ...(a.makeupId && { makeupId: a.makeupId }) })

// ---------------------------------------------------------------- Starting (Requirements 2, 9 and 18)

export const startAttempt = (ctx: ChangeContext, input: {
  examId: string; arrivedAt: Date; loginAt: Date | null; intro: IntroAnswerInput[]
}) => runChange<{ attemptId: string }>(ctx, async (c) => {
  if (c.role !== 'STUDENT') return fail('auth.actionForbidden')
  const studentId = c.actorId!
  await shareExam(c, input.examId) // From here no change of the exam, its questions, makeup exams or intro questions (2.9)
  const own = await ownExam(c.tx, studentId, input.examId, c.now)
  if (!own) return fail('auth.forbidden')
  if (own.hereId) return own.hereId === own.runningId ? { success: true, data: { attemptId: own.hereId } } : fail('examTaking.alreadySent')
  if (own.startsAt > input.arrivedAt) {
    return { ...fail('examTaking.notStarted'), params: { date: formatDate(own.startsAt), time: formatTime(own.startsAt) } }
  }
  if (!own.canStart) return fail('examTaking.over')

  const wanted = await c.tx.examIntroQuestion.findMany({ where: { examId: own.id, retiredAt: null }, orderBy: { position: 'asc' } })
  const intro = checkIntroAnswers(wanted, input.intro)
  if (!intro.success) return intro

  const exam = await c.tx.exam.findUniqueOrThrow({ where: { id: own.id }, select: { shuffleQuestions: true, shuffleOptions: true } })
  const questions = (await c.tx.examQuestion.findMany({
    where: { examId: own.id, state: 'IN' }, orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { id: true },
  })).map((q) => q.id)
  const id = randomUUID()
  const { count } = await c.tx.examAttempt.createMany({ skipDuplicates: true, data: {
    id, examId: own.id, studentId, makeupId: own.makeupId, enrollmentId: own.enrollmentId,
    startedAt: c.now, endsSetAt: c.now, endsAt: new Date(Math.min(c.now.getTime() + own.durationMinutes * 60_000, own.endsAt.getTime())),
    questionOrder: exam.shuffleQuestions ? shuffled(questions) : questions, optionSeed: exam.shuffleOptions ? randomUUID() : null,
  } })
  if (count === 0) { // The same start arrived twice at the same moment, and the other one was faster (2.7)
    const first = await c.tx.examAttempt.findFirstOrThrow({ where: { examId: own.id, studentId, makeupId: own.makeupId }, select: { id: true } })
    return { success: true, data: { attemptId: first.id } }
  }
  await c.tx.examIntroAnswer.createMany({ data: intro.data.map((a) => ({ attemptId: id, ...a })) })
  // 9.3. Only a makeup exam can find one
  const [earlier] = await c.tx.examAttempt.updateManyAndReturn({
    where: { examId: own.id, studentId, id: { not: id }, endKind: null, endsAt: { gt: c.now } },
    data: { endsAt: c.now, endsSetAt: c.now, endKind: 'REPLACED' }, select: { id: true },
  })
  await recordChange(c, [{ action: 'exam_attempt_started', details: {
    ...ids({ id, examId: own.id, offeringId: own.offeringId, makeupId: own.makeupId }), ...(earlier && { endedAttemptId: earlier.id }),
  } }])
  return { success: true, data: { attemptId: id } }
}, null)

// ---------------------------------------------------------------- The common beginning of everything in an attempt

/** Until the end of this transaction nobody can change the exam or end the attempt. `over`: why it does not run (3.6, 8.7) */
async function enter(c: Change, attemptId: string, arrivedAt: Date): Promise<
  { stop: Outcome<never> } | { stop: null; a: Locked; over: Extract<AttemptState, { state: 'ENDED' | 'CANCELLED' }> | null }
> {
  if (c.role !== 'STUDENT') return { stop: fail('auth.actionForbidden') }
  const found = await c.tx.examAttempt.findFirst({ where: { id: attemptId, studentId: c.actorId! }, select: { examId: true } })
  if (!found) return { stop: fail('auth.forbidden') }
  await shareExam(c, found.examId)
  const [a] = await c.tx.$queryRaw<Locked[]>`
    SELECT a.id, a.exam_id AS "examId", e.offering_id AS "offeringId", a.makeup_id AS "makeupId", a.started_at AS "startedAt", a.ends_at AS "endsAt",
      a.end_kind AS "endKind", a.page_number AS "pageNumber", a.login_at AS "loginAt", a.question_order AS "questionOrder", a.option_seed AS "optionSeed",
      e.cancelled_at IS NOT NULL AS cancelled, ${inOffering(c.actorId!, Prisma.sql`e.offering_id`)} AS allowed
    FROM exam_attempts a JOIN exams e ON e.id = a.exam_id WHERE a.id = ${attemptId}::uuid FOR NO KEY UPDATE OF a`
  if (!a.allowed) return { stop: fail('auth.forbidden') } // 8.9
  const over = a.endKind !== null || arrivedAt >= a.endsAt
    ? { state: 'ENDED' as const, by: a.endKind ?? 'TIME' as const, at: a.endsAt.toISOString(), lost: 0 }
    : a.cancelled ? { state: 'CANCELLED' as const } : null
  return { stop: null, a, over }
}

async function running(c: Change, a: Locked, arrivedAt: Date, seenTag: string | null): Promise<Extract<AttemptState, { state: 'RUNNING' }>> {
  const rows = await c.tx.examQuestion.findMany({ where: { examId: a.examId, state: 'IN' }, select: { id: true, points: true, addedAt: true, textCorrectedAt: true } })
  const tag = contentTag(rows.map((r) => ({ ...r, points: r.points.toString() })))
  const answer = { state: 'RUNNING' as const, left: Math.max(0, a.endsAt.getTime() - Math.max(arrivedAt.getTime(), c.clock().getTime())), endsAt: a.endsAt.toISOString(), tag }
  if (tag === seenTag) return answer
  const facts = new Map(rows.map((r) => [r.id, r]))
  const questions = (await studentQuestions(c.tx, a.examId)).map((q) => ({ ...q, addedAt: facts.get(q.id)!.addedAt }))
  const corrected = (id: string) => (facts.get(id)!.textCorrectedAt ?? a.startedAt) > a.startedAt
  return { ...answer, questions: inOrder(a, questions).map((q) => ({ ...q, corrected: corrected(q.id) })) }
}

// ---------------------------------------------------------------- The page in use (6.5, 6.7)

/** Makes this page the one that may save, and gives it everything it needs to work without a connection (4.1) */
export const openAttempt = (ctx: ChangeContext, input: { attemptId: string; arrivedAt: Date; loginAt: Date | null }) =>
  runChange<AttemptState>(ctx, async (c) => {
    const entered = await enter(c, input.attemptId, input.arrivedAt)
    if (entered.stop) return entered.stop
    const { a, over } = entered
    if (over) return { success: true, data: over }
    const page = a.pageNumber + 1
    await c.tx.examAttempt.update({ where: { id: a.id }, data: { pageNumber: page, loginAt: input.loginAt } })
    if (a.loginAt && input.loginAt && a.loginAt.getTime() !== input.loginAt.getTime()) { // P1
      await recordChange(c, [{ action: 'exam_attempt_continued', details: ids(a) }])
    }
    const answers = await c.tx.examAnswer.findMany({ where: { attemptId: a.id } })
    return { success: true, data: {
      ...await running(c, a, input.arrivedAt, null), page, answers: answers.map((x): Choice => [x.questionId, x.optionKey, x.page, x.place]),
    } }
  }, null)

// ---------------------------------------------------------------- Saving and submitting (Requirements 3, 5 and 7)

/**
 * `submit` ends the attempt in the same change (7.3). An empty list only asks for the state (8.1).
 * It never reads the correct answers and calculates no points, so right and wrong take the same time (13.3).
 */
export const saveAnswers = (ctx: ChangeContext, input: {
  attemptId: string; arrivedAt: Date; page: number; tag: string; choices: Choice[]; submit: boolean
}) => runChange<AttemptState>(ctx, async (c) => {
  const entered = await enter(c, input.attemptId, input.arrivedAt)
  if (entered.stop) return entered.stop
  const { a, over } = entered
  if (over?.state === 'CANCELLED') return { success: true, data: over }
  const { choices } = input
  const known = choices.length === 0 ? [] : await c.tx.examQuestion.findMany({
    where: { examId: a.examId, id: { in: choices.map((x) => x[0]) }, state: { not: 'DROPPED' } }, select: { id: true, state: true },
  })
  // 5.6. The keys 1 to 4 belong to every question, so the schema of the route has checked the option
  if (known.length !== choices.length || choices.some((x) => x[2] > a.pageNumber)) return fail('auth.actionForbidden')
  const inside = new Set(known.filter((q) => q.state === 'IN').map((q) => q.id))
  const wanted = choices.filter((x) => inside.has(x[0]))

  if (over) return { success: true, data: { ...over, lost: wanted.length - await savedCount(c, a.id, wanted) } }
  if (input.page !== a.pageNumber) return { success: true, data: { state: 'OTHER_PAGE' } }

  let newer: Choice[] = []
  if (wanted.length > 0 && await write(c, a, wanted, input.arrivedAt) < wanted.length) {
    const sent = new Map(wanted.map((x) => [x[0], x]))
    const rows = await c.tx.examAnswer.findMany({ where: { attemptId: a.id, questionId: { in: [...sent.keys()] } } })
    newer = rows.map((r): Choice => [r.questionId, r.optionKey, r.page, r.place])
      .filter(([q, , page, place]) => page !== sent.get(q)![2] || place !== sent.get(q)![3])
  }
  if (input.submit) {
    await c.tx.examAttempt.update({ where: { id: a.id }, data: { endsAt: input.arrivedAt, endsSetAt: c.now, endKind: 'SUBMITTED' } })
    await recordChange(c, [{ action: 'exam_attempt_submitted', details: ids(a) }])
    return { success: true, data: { state: 'ENDED', by: 'SUBMITTED', at: input.arrivedAt.toISOString(), lost: 0 } }
  }
  return { success: true, data: { ...await running(c, a, input.arrivedAt, input.tag), ...(newer.length > 0 && { newer }) } }
}, null)

const lists = (choices: Choice[]) => [0, 1, 2, 3].map((i) => choices.map((x) => x[i])) as [string[], number[], number[], number[]]

/** The newer choice wins, in whatever order the requests arrive (5.4), and the same one again changes nothing (5.5) */
function write(c: Change, a: Locked, choices: Choice[], arrivedAt: Date): Promise<number> {
  const [questions, options, pages, places] = lists(choices)
  return c.tx.$executeRaw`
    INSERT INTO exam_answers (attempt_id, exam_id, exam_question_id, option_key, page, place, saved_at)
    SELECT ${a.id}::uuid, ${a.examId}::uuid, n.*, ${arrivedAt}::timestamptz
    FROM unnest(${questions}::uuid[], ${options}::smallint[], ${pages}::int[], ${places}::int[]) n
    ON CONFLICT (attempt_id, exam_question_id) DO UPDATE
    SET option_key = EXCLUDED.option_key, page = EXCLUDED.page, place = EXCLUDED.place, saved_at = EXCLUDED.saved_at
    WHERE (exam_answers.page, exam_answers.place) < (EXCLUDED.page, EXCLUDED.place)`
}

async function savedCount(c: Change, attemptId: string, choices: Choice[]): Promise<number> {
  if (choices.length === 0) return 0
  const [questions, , pages, places] = lists(choices)
  const [{ count }] = await c.tx.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM unnest(${questions}::uuid[], ${pages}::int[], ${places}::int[]) n (question, page, place)
    JOIN exam_answers x ON x.attempt_id = ${attemptId}::uuid AND x.exam_question_id = n.question AND (x.page, x.place) >= (n.page, n.place)`
  return count
}
