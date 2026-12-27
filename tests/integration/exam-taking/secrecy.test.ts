import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PUT as saveRoute } from '@/app/api/attempts/[id]/answers/route'
import { POST as openRoute } from '@/app/api/attempts/[id]/page/route'
import { POST as startRoute } from '@/app/api/exams/[id]/attempt/route'
import { db } from '@/lib/db'
import { examResults, studentResult } from '@/lib/db/queries/exam-results'
import { studentQuestions } from '@/lib/db/queries/exam-view'
import { examSize, openExams, ownExam, ownExamPage } from '@/lib/db/queries/own-exams'
import { addQuestions, correctQuestion } from '@/lib/exams'
import type { Outcome } from '@/lib/academics/change'
import { loadVersion } from '@/lib/db/queries/question-versions'
import { insist, saved } from '../academics/world'
import { hidesAnswers, hidesOrder, hidesQuestions } from '../exams/secrets'
import { newExam, newQuestion, publish, published, school, T, type School } from '../exams/world'
import { clearCookies } from '../setup/next-mocks'
import { logIn } from '../setup/log-in'
import { admin, at, attempt, begin, option, student } from './world'

// Requirement 13. The routes are called as a browser does it, so status, headers and body are compared. The time stands
// still. Every task that adds a page or an answer about an attempt adds it here.

const NOW = at('09:05')
let s: School
/** One runs and is shuffled, one has submitted, one has not started */
let runs: string, sent: string, waits: string
let running: { attemptId: string; ids: string[]; wrong: Record<string, number> }
let ended: string
let draft: string

beforeAll(async () => {
  s = await school(3)
  ;[runs, sent, waits] = s.students
  await published(s, 6)
  await publish(s.midterm, { shuffleQuestions: true, shuffleOptions: true })
  draft = await newExam(s.offeringId)
  const x = await begin(runs, s.midterm, at('09:00'))
  const y = await begin(sent, s.midterm, at('09:00'))
  await y.page.save(student(sent, at('09:04')), [y.page.choice(y.page.ids[0], 1)], { submit: true })
  // Two that are added in the same moment: their order must not show the order of the exam
  const more = [await newQuestion(s), await newQuestion(s)]
  await saved(insist((confirmed) => addQuestions(admin(s, '09:03'), { examId: s.midterm, questionIds: more, confirmed })))
  running = { attemptId: x.attemptId, ids: x.page.ids, wrong: {} }
  for (const id of x.page.ids) running.wrong[id] = await option(id, false)
  ended = y.attemptId
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
})
afterAll(() => vi.useRealTimers())

const HOST = 'site.example'
type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>
async function ask(handler: Handler, method: string, studentId: string, id: string, input: unknown) {
  delete (globalThis as { examRequests?: unknown }).examRequests // Not the limit of 5.8
  clearCookies()
  await logIn(studentId)
  const body = JSON.stringify(input)
  const headers = {
    host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)),
  }
  const response = await handler(new Request(`https://${HOST}/`, { method, headers, body }), { params: Promise.resolve({ id }) })
  return { status: response.status, headers: [...response.headers], body: await response.text() }
}

const start = (studentId: string, examId: string) => ask(startRoute, 'POST', studentId, examId, { intro: [] })
/** The number of the page goes up with every opening. It is no part of the content */
async function open(studentId: string, id: string) {
  await db.examAttempt.updateMany({ where: { id, endKind: null }, data: { pageNumber: 1 } })
  return ask(openRoute, 'POST', studentId, id, {})
}
type Change = { choices?: unknown[]; submit?: boolean; tag?: string }
async function save(studentId: string, id: string, { choices = [], submit = false, tag = 'old' }: Change = {}) {
  const { pageNumber: page } = await attempt(id)
  return ask(saveRoute, 'PUT', studentId, id, { page, tag, submit, choices })
}
/** Every question with the same option: right for some, wrong for the others */
const choices = () => running.ids.map((id, i) => [id, 1, 1, i + 1])

type Responses = Record<string, () => Promise<unknown>>
/** To a student who has not started, or has nothing to do with it */
const BEFORE_START: Responses = {
  'the lists': async () => [
    await ownExamPage(db, waits, 'NEXT', 1, at('08:00')), await ownExamPage(db, waits, 'NOW', 1, NOW), await ownExamPage(db, sent, 'PAST', 1, NOW),
  ],
  'the page of the exam': async () => [await ownExam(db, waits, s.midterm, NOW), await openExams(db, waits, NOW)],
  'a start too early': () => {
    vi.setSystemTime(at('08:59'))
    return start(waits, s.midterm).finally(() => vi.setSystemTime(NOW))
  },
  'a start of a draft': () => start(waits, draft),
  'the attempt of another student': async () => [
    await open(waits, running.attemptId), await save(waits, running.attemptId, { choices: choices(), submit: true }),
  ],
}
const AFTER_START: Responses = {
  'the number of questions and points': () => examSize(db, s.midterm),
  'the running exam in the lists': async () => [await ownExamPage(db, runs, 'NOW', 1, NOW), await ownExam(db, runs, s.midterm, NOW)],
  'starting again': () => start(runs, s.midterm),
  'opening the page': () => open(runs, running.attemptId),
  'a save': () => save(runs, running.attemptId, { choices: choices() }),
  'a question that does not exist': () => save(runs, running.attemptId, { choices: [[randomUUID(), 1, 1, 1]] }),
  'after the submission': async () => [
    await open(sent, ended), await save(sent, ended, { choices: choices() }), await save(sent, ended, { submit: true }), await start(sent, s.midterm),
  ],
  'the result before the release': async () => {
    const early = new Date(T('11-11T12:00').getTime() - 1)
    return [await studentResult(db, s.midterm, sent, NOW), await studentResult(db, s.midterm, sent, early), await studentResult(db, s.midterm, waits, early)]
  },
}
const ALL = Object.entries({ ...BEFORE_START, ...AFTER_START })

describe('nothing changes for a student', () => {
  it.each(ALL)('when only the correct answers and difficulties change: %s', async (_name, response) => {
    expect(await hidesAnswers(response)).toBe(true)
  })

  it.each(ALL)('when only the order in the exam and in the bank changes: %s', async (_name, response) => {
    expect(await hidesOrder(response)).toBe(true)
  })

  it.each(Object.entries(BEFORE_START))('when the questions change: %s', async (_name, response) => {
    expect(await hidesQuestions(response)).toBe(true)
  })
})

describe('the test finds a mistake', () => {
  it('the result for staff', async () => {
    expect(await hidesAnswers(() => examResults(db, [s.midterm], [sent], NOW))).toBe(false)
  })
  it('the questions without shuffling', async () => {
    expect(await hidesOrder(() => studentQuestions(db, s.midterm))).toBe(false)
  })
  it('the questions before the start', async () => {
    expect(await hidesQuestions(() => open(runs, running.attemptId))).toBe(false)
  })
})

it('a right and a wrong choice get the same answer, also at the submission (13.3)', async () => {
  const [question] = running.ids
  const right = await option(question, true)
  const answers = async (key: number, place: number) => (await save(runs, running.attemptId, { choices: [[question, key, 1, place]] })).body
  expect(await answers(right, 101)).toBe(await answers(running.wrong[question], 102))
  const submissions: string[] = []
  for (const isRight of [true, false]) {
    const x = await school(1)
    await published(x, 1)
    const { page, attemptId } = await begin(x.students[0], x.midterm, at('09:00'))
    const chosen = await option(page.ids[0], isRight)
    submissions.push((await save(x.students[0], attemptId, { choices: [[page.ids[0], chosen, 1, 1]], submit: true })).body)
  }
  expect(submissions[0]).toBe(submissions[1])
})

it('an exam that is no own exam, a draft and an unknown ID are the same (14.3)', async () => {
  const other = await school(0)
  await published(other, 1)
  const unknown = await start(waits, randomUUID())
  for (const id of [draft, s.final, other.midterm]) expect(await start(waits, id)).toEqual(unknown)
})

it('the audit log has only IDs of the attempt, never a question, an option or points (13.7)', async () => {
  const entries = await db.auditLog.findMany({ where: { action: { startsWith: 'exam_attempt' } } })
  expect(entries.length).toBeGreaterThan(2)
  // The tests above opened the exam on other pages many times. The owner wants no record of that
  expect([...new Set(entries.map(({ action }) => action))].sort()).toEqual(['exam_attempt_started', 'exam_attempt_submitted'])
  const allowed = ['attemptId', 'endedAttemptId', 'examId', 'makeupId', 'offeringId']
  for (const { details } of entries) {
    expect(Object.keys(details as object).filter((key) => !allowed.includes(key))).toEqual([])
    for (const id of running.ids) expect(JSON.stringify(details)).not.toContain(id)
  }
})

it('the real correction of only the correct answer and the difficulty gives a running attempt no sign (8.5)', async () => {
  const x = await school(1)
  await published(x, 3)
  await publish(x.midterm, { shuffleQuestions: true, shuffleOptions: true })
  const [a] = x.students
  const { page, attemptId } = await begin(a, x.midterm, at('09:00'))
  const responses = async () => {
    const opened = await open(a, attemptId)
    const { tag } = JSON.parse(opened.body).data
    // With the mark that the page has, so new questions would come only after a change
    return [opened, await save(a, attemptId, { tag: page.tag, choices: [[page.ids[0], 1, 1, 1]] }), tag, await ownExam(db, a, x.midterm, NOW)]
  }
  await responses() // Saves the choice
  const before = await responses()
  const row = await db.examQuestion.findUniqueOrThrow({ where: { id: page.ids[0] } })
  for (const bankVersion of [null, 1]) { // Only in this exam, then also in the bank
    const { version: seenVersion } = await db.examQuestion.findUniqueOrThrow({ where: { id: row.id } })
    const now = (await loadVersion(db, row.questionId, seenVersion))!
    const input = {
      examId: x.midterm, examQuestionId: row.id, seenVersion, bankVersion, addAnyway: true,
      content: { text: now.text, options: now.options, correct: (now.optionKeys.indexOf(now.correctKey) + 1) % 4, difficulty: 'HARD' as const },
    }
    await saved(insist((confirmed) => correctQuestion(admin(x, '09:04'), { ...input, confirmed }) as Promise<Outcome<unknown>>))
    expect((await db.examQuestion.findUniqueOrThrow({ where: { id: row.id } })).version).toBeGreaterThan(seenVersion)
    expect(await responses()).toEqual(before)
  }
})
