import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { practiceList, practicePage } from '@/lib/db/queries/practice-exams'
import { practiceResult } from '@/lib/db/queries/practice-results'
import { reportPage } from '@/lib/db/queries/question-reports'
import { codes, saved } from '../academics/world'
import { content, newVersion, published, school } from '../exams/world'
import {
  after, bank, banks, everythingOf, HOUR, listOf, made, make, NOW, older, pageOf, questionsOf, resultOf, rightAnswers, save, student, wrong,
} from './world'

type Banks = Awaited<ReturnType<typeof banks>>
const SUBMITTED = { success: true, data: { state: 'SUBMITTED' } }

describe('answering (Requirement 3)', () => {
  let s: Banks
  beforeAll(async () => {
    s = await banks(2, 6)
  })

  it('saves each answer, shows it again, and takes the last one', async () => {
    const id = await made(s.student, s.subjects[0])
    expect(await save(s.student, id, [[2, 3]])).toEqual({ success: true, data: { state: 'OPEN' } })
    await saved(save(s.student, id, [[2, 4], [5, 1]]))
    const page = await pageOf(s.student, id)
    if (page?.state !== 'OPEN') throw new Error(page?.state)
    expect(page.questions.map(({ place, chosen }) => [place, chosen])).toEqual([[1, null], [2, 4], [3, null], [4, null], [5, 1]])
    // The order and the texts of the bank (3.1), and nothing else (7.5)
    const [first] = await questionsOf(id)
    const version = await db.questionVersion.findFirstOrThrow({ where: { questionId: first } })
    expect(page.questions[0]).toEqual({
      place: 1, text: version.text, chosen: null, options: version.options.map((text, i) => ({ key: version.optionKeys[i], text })),
    })
    expect((await listOf(s.student)).unfinished).toMatchObject([{ id, total: 5, answered: 2 }])
  })

  it('saves nothing when one place does not exist', async () => {
    const id = await made(s.student, s.subjects[1])
    const before = await everythingOf(s.student)
    expect(codes(await save(s.student, id, [[1, 1], [6, 1]]))).toBe('auth.actionForbidden')
    expect(await everythingOf(s.student)).toEqual(before)
    // The last moment is one millisecond before 24 hours (3.6)
    expect(codes(await save(s.student, id, [[1, 1]], true, after(24 * HOUR)))).toBe('practice.over')
    expect(await everythingOf(s.student)).toEqual(before)
    expect(await save(s.student, id, [[1, 1]], true, after(24 * HOUR - 1))).toEqual(SUBMITTED)
  })
})

describe('submitting', () => {
  it('counts one point for each right answer, and none without an answer (3.4, 4.1)', async () => {
    const s = await banks(1, 5)
    const id = await made(s.student, s.subjects[0])
    const right = await rightAnswers(id)
    await saved(save(s.student, id, [...right.slice(0, 2), ...wrong(right.slice(2, 4))]))
    expect(await resultOf(s.student, id)).toEqual({ state: 'UNFINISHED' })
    // The submission brings the last choices of the page
    expect(await save(s.student, id, wrong(right.slice(1, 2)), true, after(1))).toEqual(SUBMITTED)
    const result = await resultOf(s.student, id, after(1))
    if (result?.state !== 'SUBMITTED') throw new Error(result?.state)
    expect(result).toMatchObject({ score: 1, total: 5, submittedAt: after(1) })
    expect(result.questions!.map(({ correct }) => correct)).toEqual(right.map(([, key]) => key))
    expect(result.questions!.map(({ chosen }) => chosen !== null)).toEqual([true, true, true, true, false])
    expect(await pageOf(s.student, id)).toEqual({ state: 'SUBMITTED' })
  })

  it('keeps the first submission, and refuses an answer after it (3.5)', async () => {
    const s = await banks(1, 5)
    const id = await made(s.student, s.subjects[0])
    const right = await rightAnswers(id)
    await saved(save(s.student, id, right, true))
    const before = await everythingOf(s.student)
    expect(await save(s.student, id, wrong(right), true, after(5))).toEqual(SUBMITTED)
    expect(codes(await save(s.student, id, wrong(right)))).toBe('academics.staleData')
    expect(await everythingOf(s.student)).toEqual(before)
  })

  it('at the same moment as other submissions and single answers gives one score that fits the answers', async () => {
    const s = await banks(1, 5)
    const id = await made(s.student, s.subjects[0])
    const right = await rightAnswers(id)
    const requests = [...right.map((one) => save(s.student, id, [one])), save(s.student, id, wrong(right), true), save(s.student, id, right, true),
      ...right.map((one) => save(s.student, id, wrong([one])))]
    const outcomes = await Promise.all(requests)
    expect(outcomes.slice(5, 7)).toEqual([SUBMITTED, SUBMITTED])
    expect(new Set(outcomes.map(codes)).difference(new Set(['saved', 'academics.staleData'])).size).toBe(0)
    const row = await db.practiceExam.findUniqueOrThrow({ where: { id }, include: { questions: { orderBy: { place: 'asc' } } } })
    // Whichever submission was first, all answers are right or all are wrong
    expect(row.questions.every(({ optionKey }, i) => (optionKey === right[i][1]) === (row.score === 5))).toBe(true)
    expect([0, 5]).toContain(row.score)
  })
})

describe('the result and the list (Requirement 4)', () => {
  it('keep the version and the score of a question that was edited or hidden, and note only the edit (3.7, 3.8, 4.2, 4.4)', async () => {
    const s = await banks(1, 5)
    const id = await made(s.student, s.subjects[0])
    const [edited, hidden, laterEdited] = await questionsOf(id)
    const texts = await pageOf(s.student, id)
    await newVersion(s, edited, content('نص جديد', { correct: 3 }))
    await db.question.update({ where: { id: hidden }, data: { hiddenAt: NOW } })
    expect(await pageOf(s.student, id)).toEqual(texts)
    const right = await rightAnswers(id)
    await saved(save(s.student, id, right, true))
    await newVersion(s, laterEdited, content('نص آخر', { correct: 3 }))
    const result = await resultOf(s.student, id)
    expect(result).toMatchObject({ state: 'SUBMITTED', score: 5 })
    const questions = result?.state === 'SUBMITTED' ? result.questions! : []
    expect(questions.map((q) => q.edited)).toEqual([true, false, true, false, false])
    expect(questions.map(({ text, options }) => ({ text, options }))).toEqual(
      texts?.state === 'OPEN' ? texts.questions.map(({ text, options }) => ({ text, options })) : null)
    expect(Object.keys(questions[1]).sort()).toEqual(['chosen', 'correct', 'edited', 'options', 'place', 'reported', 'text'])
  })

  it('count the correct answer of the version that the student saw, not the one of a later edit (3.7)', async () => {
    const s = await banks(1, 5)
    const id = await made(s.student, s.subjects[0])
    const seen = await rightAnswers(id)
    for (const questionId of await questionsOf(id)) await newVersion(s, questionId, content(`جواب آخر ${questionId}`, { correct: 3 }))
    const keys = await db.answerKey.findMany({ where: { number: 2, questionId: { in: await questionsOf(id) } } })
    const now = new Map(keys.map(({ questionId, correctKey }) => [questionId, correctKey]))
    const edited = (await questionsOf(id)).map((questionId, i): (typeof seen)[number] => [seen[i][0], now.get(questionId)!])
    // The keys of the options are random, so a new one can be the old one
    const same = edited.filter(([, key], i) => key === seen[i][1]).length
    await saved(save(s.student, id, edited, true))
    expect(await resultOf(s.student, id)).toMatchObject({ state: 'SUBMITTED', score: same, total: 5 })
  })

  it('show the questions for 24 hours, and then only the score (4.3, 4.5)', async () => {
    const s = await banks(1, 5)
    const id = await made(s.student, s.subjects[0])
    await saved(save(s.student, id, await rightAnswers(id), true, after(HOUR)))
    expect(await resultOf(s.student, id, after(25 * HOUR - 1))).toMatchObject({ score: 5, questions: { length: 5 } })
    expect(await resultOf(s.student, id, after(25 * HOUR))).toMatchObject({ score: 5, total: 5, questions: null })
  })

  it('list the submitted ones, newest first, in pages of 20, without those that ended without a result (3.9, 4.7)', async () => {
    const s = await banks(2, 5)
    const [a, b] = s.subjects
    await older(s.student, a, 21, (i) => ({ submittedAt: after(i), score: i % 5 }))
    const replaced = await made(s.student, b)
    const over = await made(s.student, b, after(1), { ends: replaced })
    const now = after(24 * HOUR + 1)
    expect((await listOf(s.student, after(2))).unfinished.map((p) => p.id)).toEqual([over])
    const first = await listOf(s.student, now)
    expect(first).toMatchObject({ unfinished: [], submitted: { total: 21, page: 1, pages: 2, items: { length: 20 } } })
    expect(first.submitted.items.map((p) => p.submittedAt)).toEqual(Array.from({ length: 20 }, (_, i) => after(20 - i)))
    expect((await listOf(s.student, now, 2)).submitted.items).toMatchObject([{ submittedAt: after(0), subjectId: a, score: 0, total: 5 }])
    expect((await listOf(s.student, now, 3)).submitted).toMatchObject({ page: 2, items: { length: 1 } }) // After the last page
  })

  it('hide the scores of a subject while its exam is open, and keep unfinished work (2.7, 7.8)', async () => {
    const s = await school(1)
    const [id] = s.students
    await bank(s, 5)
    const DURING = new Date('2026-11-10T10:00:00Z')
    const earlier = after(-2 * HOUR, DURING)
    const done = await made(id, s.subjectId, earlier)
    await saved(save(id, done, [], true, earlier))
    const open = await made(id, s.subjectId, earlier)
    await saved(save(id, open, [[1, 2]], false, earlier))
    await published(s, 1)
    const during = await listOf(id, DURING)
    expect(during).toMatchObject({ subjects: [{ exam: { type: 'MIDTERM' } }], submitted: { items: [{ id: done, score: null }] }, unfinished: [{ id: open }] })
    expect(codes(await make(student(id, DURING), s.subjectId, { ends: open }))).toBe('practice.openExam')
    const END = new Date('2026-11-10T12:00:00Z')
    expect(await listOf(id, END)).toMatchObject({ subjects: [{ exam: null }], submitted: { items: [{ score: 0 }] } })
    expect(await pageOf(id, open, END)).toMatchObject({ state: 'OPEN', questions: [{ chosen: 2 }, {}, {}, {}, {}] })
  })
})

it('opening a page never changes data, also after 24 hours (8.4)', async () => {
  const s = await banks(2, 5)
  const [done, open] = [await made(s.student, s.subjects[0]), await made(s.student, s.subjects[1])]
  await saved(save(s.student, done, [[1, 1]], true))
  const before = await everythingOf(s.student)
  for (const now of [after(1), after(25 * HOUR)]) {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`
      for (const id of [done, open]) {
        await practicePage(tx, s.student, id, now)
        await practiceResult(tx, s.student, id, now)
      }
      await practiceList(tx, s.student, 1, now)
      await reportPage(tx, { closed: false }, 1)
    })
  }
  expect(await everythingOf(s.student)).toEqual(before)
})
