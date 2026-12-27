import { randomUUID } from 'node:crypto'
import { createElement } from 'react'
import { beforeAll, describe, expect, it } from 'vitest'
import { runChange } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { examReleases, resultsVisible, stateOf } from '@/lib/db/queries/exam-release'
import { studentQuestions } from '@/lib/db/queries/exam-view'
import { ownRequest } from '@/lib/db/queries/makeups'
import { addNewQuestion, correctQuestion, refreshQuestion } from '@/lib/exams'
import { openExam } from '@/lib/exams/access'
import { requestMakeup } from '@/lib/exams/request-makeup'
import { createQuestion, editQuestion, setHidden } from '@/lib/question-bank'
import { hidesAnswers, hidesQuestions } from './secrets'
import { as, content, newStudent, published, school, T, type School } from './world'

// Every task that adds a response to a student about an exam adds it here, or for an attempt in exam-taking/secrecy.test.ts:
// pages, actions, routes and errors.
// Practice exams have their own file: tests/integration/practice/secrecy.test.ts

const DURING = T('11-10T10:00')
let s: School
let ids: string[]

beforeAll(async () => {
  s = await school(1)
  ids = await published(s, 6)
})

/** A student tries an action of admin or of a teacher */
const refused = (examId: string) => runChange(as(s.students[0], 'STUDENT', DURING), async (c) => {
  const { stop } = await openExam(c, examId)
  return stop ?? { success: true, data: null }
}, null)

/** The same for the operations of an exam that answer staff with a question */
async function refusedInExam() {
  const ctx = as(s.students[0], 'STUDENT', DURING)
  const { text, options } = await db.questionVersion.findFirstOrThrow({ where: { questionId: ids[0] } })
  const row = await db.examQuestion.findFirstOrThrow({ where: { examId: s.midterm, questionId: ids[0] } })
  const input = { examId: s.midterm, content: { ...content(text), options }, addAnyway: false, confirmed: [] }
  return [
    await addNewQuestion(ctx, { ...input, id: randomUUID() }),
    await correctQuestion(ctx, { ...input, examQuestionId: row.id, seenVersion: 9, bankVersion: 9 }),
    await refreshQuestion(ctx, { examId: s.midterm, examQuestionId: row.id, seenVersion: 9, confirmed: [] }),
  ]
}

/** A new student each time, because a request is possible only once */
async function request() {
  const id = await newStudent(s)
  const send = (now: Date, examId = s.midterm) => requestMakeup(as(id, 'STUDENT', now), { examId, reason: 'مرض' })
  const late = await send(T('11-12T10:00'))
  return [late, await send(DURING), await send(DURING), await ownRequest(db, id, s.midterm), await send(DURING, s.final)]
}

/** A student sends the question itself, which would be a duplicate or a change that is shown to others */
async function refusedInBank() {
  const ctx = as(s.students[0], 'STUDENT', DURING)
  const { text, options } = await db.questionVersion.findFirstOrThrow({ where: { questionId: ids[0] } })
  const input = { id: ids[0], content: { ...content(text), options }, addAnyway: false }
  return [
    await createQuestion(ctx, { ...input, id: randomUUID(), subjectId: s.subjectId }),
    await editQuestion(ctx, { ...input, seenVersion: 9 }),
    await setHidden(ctx, { id: ids[0], hidden: true }),
  ]
}

type Responses = Record<string, () => Promise<unknown>>
/** Also before the student starts */
const BEFORE_START: Responses = {
  'the state and the release': () => examReleases(db, [s.midterm], DURING),
  'the state in a list': () => db.$queryRaw`SELECT ${stateOf(DURING)} AS state FROM exams e WHERE e.id = ${s.midterm}::uuid`,
  'whether results are visible': () => resultsVisible(db, s.midterm, s.students[0], DURING),
  'an action that is not allowed': () => refused(s.midterm),
  'the request of a makeup exam': request,
  'the corrections in an exam, which are not allowed': refusedInExam,
  'the actions of the bank, which are not allowed': refusedInBank,
}
const AFTER_START: Responses = {
  'the questions of the exam, as in the preview': () => studentQuestions(db, s.midterm),
}

const keyOf = (questionId: string) => db.answerKey.findFirstOrThrow({ where: { questionId } })
/** The answers of a student to four questions. If every correct key moves by the same step, always one of them is right */
let chosen: number[] | undefined
async function points() {
  const keys = (await Promise.all(ids.slice(0, 4).map(keyOf))).map((k) => k.correctKey)
  chosen ??= keys.map((key, i) => ((key - 1 + i) % 4) + 1)
  return { points: keys.filter((key, i) => key === chosen![i]).length }
}
/** Built on purpose. If the test does not find one of them, it is worth nothing */
const MISTAKES: Responses = {
  'the query of the teachers': () => db.examQuestion.findMany({
    where: { examId: s.midterm }, include: { questionVersion: { include: { answerKey: true } } },
  }),
  'another name for the field': async () => ({ q: ids[0], z: ((await keyOf(ids[0])).correctKey * 7) % 5 }),
  'only the order of the options': async () => {
    const { correctKey } = await keyOf((await db.examQuestion.findFirstOrThrow({ where: { examId: s.midterm, position: 1 } })).questionId)
    const [{ options }] = await studentQuestions(db, s.midterm)
    return options.toSorted((a, b) => Number(b.key === correctKey) - Number(a.key === correctKey))
  },
  'only an address': async () => ({ href: `/student/exams/1?d=${(await keyOf(ids[1])).difficulty}` }),
  'only whether an answer is right': async () => ({ ok: (await keyOf(ids[2])).correctKey === 2 }),
  'only the text of an error': async () => {
    throw new Error(`wrong key, not ${(await keyOf(ids[3])).correctKey}`)
  },
  'only the number of right answers': points,
  'only the body of a route': async () => Response.json({ key: (await keyOf(ids[5])).correctKey }),
  'only a header of a route': async () => new Response(null, { headers: { 'x-key': `${(await keyOf(ids[5])).correctKey}` } }),
  'inside a Map': async () => new Map([[ids[4], new Set([(await keyOf(ids[4])).difficulty])]]),
}

describe('a response to a student does not change when only the correct answers and difficulties change', () => {
  it.each(Object.entries({ ...BEFORE_START, ...AFTER_START }))('%s', async (_name, response) => {
    expect(await hidesAnswers(response)).toBe(true)
  })

  it.each(Object.entries(MISTAKES))('the test finds a mistake: %s', async (_name, response) => {
    expect(await hidesAnswers(response)).toBe(false)
  })
})

describe('a response before the start does not change when the questions change', () => {
  it.each(Object.entries(BEFORE_START))('%s', async (_name, response) => {
    expect(await hidesQuestions(response)).toBe(true)
  })

  it.each<[string, () => Promise<unknown>]>([
    ['the questions', () => studentQuestions(db, s.midterm)],
    ['only the length of a text', async () => (await studentQuestions(db, s.midterm))[0].text.length],
    ['only the sum of the points', () => db.examQuestion.aggregate({ where: { examId: s.midterm }, _sum: { points: true } })],
  ])('the test finds a mistake: %s', async (_name, response) => {
    expect(await hidesQuestions(response)).toBe(false)
  })
})

it('the test does not accept a page that is not rendered, because its parts have not read their data yet', async () => {
  await expect(hidesAnswers(async () => createElement('p'))).rejects.toThrow('Render the page')
})

it('a student gets the same answer for an exam and for a wrong ID', async () => {
  expect(await refused(randomUUID())).toEqual(await refused(s.midterm))
})
