import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addQuestionsAction, copyQuestionsAction, moveQuestionAction, removeQuestionAction, setPointsAction,
} from '@/app/actions/exam-questions'
import type { ChangeContext } from '@/lib/academics'
import { db } from '@/lib/db'
import { addQuestions, copyQuestions, moveQuestion, removeQuestion, setPoints } from '@/lib/exams'
import { confirm, entriesOf, failsWithItsAuditEntry, saved, unchanged } from '../academics/world'
import { logIn } from '../setup/log-in'
import { itIsAnExamAction } from './action-checks'
import {
  as, content, newExam, newQuestion, newQuestions, newVersion, nobodyStarts, publish, published, putIn, result, school, starts, T, type School,
} from './world'

const NOW = T('11-01T08:00')
const DURING = T('11-10T10:00')
const RELEASED = T('11-12T09:00')
const admin = (s: School, now = NOW) => as(s.admin, 'ADMIN', now)
const teacher = (s: School, now = NOW) => as(s.teacher, 'TEACHER', now)
/** The questions of an exam in their order */
const inside = (examId: string) => db.examQuestion.findMany({ where: { examId, state: 'IN' }, orderBy: { position: 'asc' } })
const order = async (examId: string) => (await inside(examId)).map((row) => row.questionId)
const add = (ctx: ChangeContext, examId: string, questionIds: string[], confirmed: string[] = []) => addQuestions(ctx, { examId, questionIds, confirmed })
const bank = async () => [await db.question.findMany({ orderBy: { id: 'asc' } }), await db.questionVersion.count()]
const entry = (s: School, action: string, details: object, userId = s.teacher) =>
  ({ userId, action, details: { examId: s.midterm, offeringId: s.offeringId, ...details } })

afterEach(nobodyStarts)

describe('addQuestions (8.1, 8.2)', () => {
  it('adds them in their order with 1 point and the version of the bank, which does not change', async () => {
    const s = await school()
    const [a, b, c] = await newQuestions(s, 3)
    await newVersion(s, b, content())
    const before = await bank()
    const { data, entries } = await entriesOf(() => add(teacher(s), s.midterm, [c, b, c]))
    expect(data).toEqual({ success: true, data: { added: 2 } })
    expect(await inside(s.midterm)).toMatchObject([
      { questionId: c, version: 1, addedAt: NOW }, { questionId: b, version: 2, addedAt: NOW },
    ])
    expect((await inside(s.midterm)).map((row) => row.points.toString())).toEqual(['1', '1'])
    expect(entries).toEqual([entry(s, 'exam_questions_changed', { added: [c, b] })])
    // Those that are there already are left out. Sent twice: nothing new
    expect(await add(teacher(s), s.midterm, [a, b])).toEqual({ success: true, data: { added: 1 } })
    expect(await unchanged(() => add(teacher(s), s.midterm, [a, b]))).toEqual({ success: true, data: { added: 0 } })
    expect(await order(s.midterm)).toEqual([c, b, a])
    expect(await bank()).toEqual(before)
    const more = await newQuestions(s, 1)
    await failsWithItsAuditEntry(admin(s), (ctx) => add(ctx, s.midterm, more))
  })

  it('adds nothing when one is hidden, of another subject, or no question', async () => {
    const [s, other] = [await school(), await school()]
    const [good] = await newQuestions(s, 1)
    const hidden = await newQuestion(s, content(), { hiddenAt: NOW })
    for (const wrong of [hidden, await newQuestion(other), randomUUID()]) {
      for (const ctx of [admin(s), teacher(s)]) expect(result(await unchanged(() => add(ctx, s.midterm, [good, wrong])))).toBe('academics.staleData')
    }
  })

  it('at most 200, and each one once, also with requests at the same time (8.11)', async () => {
    const s = await school()
    const ids = await newQuestions(s, 201)
    expect(result(await unchanged(() => add(admin(s), s.midterm, ids)))).toBe('exams.tooManyQuestions')
    const all = await Promise.all([add(admin(s), s.midterm, ids.slice(0, 150)), add(teacher(s), s.midterm, ids.slice(100))])
    expect(all.map(result).sort()).toEqual(['exams.tooManyQuestions', 'saved'])
    const twice = await Promise.all(Array.from({ length: 4 }, () => add(admin(s), s.final, ids.slice(0, 5))))
    expect(twice.map((outcome) => outcome.success && outcome.data.added).sort()).toEqual([0, 0, 0, 5])
    expect((await inside(s.final)).map((row) => row.position)).toEqual([1, 2, 3, 4, 5])
    // Exactly 200
    const present = await order(s.midterm)
    const others = ids.filter((id) => !present.includes(id))
    await saved(add(admin(s), s.midterm, others.slice(0, 200 - present.length)))
    expect(result(await unchanged(() => add(admin(s), s.midterm, others)))).toBe('exams.tooManyQuestions')
    expect(await inside(s.midterm)).toHaveLength(200)
  })

  it('two people add different questions: both stay (8.12)', async () => {
    const s = await school()
    const ids = await newQuestions(s, 6)
    const all = await Promise.all(ids.map((id, i) => add(i % 2 ? admin(s) : teacher(s), s.midterm, [id])))
    expect(all.map(result)).toEqual(Array(6).fill('saved'))
    expect(new Set(await order(s.midterm))).toEqual(new Set(ids))
    expect(new Set((await inside(s.midterm)).map((row) => row.position)).size).toBe(6)
  })

  it('after the first start only admin, with W28 and W35, as a correction (10.1, 15.1)', async () => {
    const s = await school()
    await published(s, 1)
    const [a, b] = await newQuestions(s, 2)
    expect(result(await unchanged(() => add(teacher(s, RELEASED), s.midterm, [a])))).toBe('W35 admin only')
    starts(s.midterm, s.students[0])
    expect(result(await unchanged(() => add(teacher(s, DURING), s.midterm, [a])))).toBe('W28 admin only')
    const { entries } = await entriesOf(() => confirm('W28', (confirmed) => add(admin(s, DURING), s.midterm, [a], confirmed)))
    expect(entries).toEqual([entry(s, 'exam_corrected', { added: [a], warnings: [{ code: 'W28', params: {} }] }, s.admin)])
    expect((await db.exam.findUniqueOrThrow({ where: { id: s.midterm } })).correctedAt).toEqual(DURING)
    await confirm('W28 W35', (confirmed) => add(admin(s, RELEASED), s.midterm, [b], confirmed))
  })
})

describe('copyQuestions (8.6)', () => {
  const copy = (ctx: ChangeContext, examId: string, fromExamId: string, confirmed: string[] = []) => copyQuestions(ctx, { examId, fromExamId, confirmed })

  it('takes order, points and the version of the bank, without hidden ones and those that are there', async () => {
    const s = await school()
    const [a, b, c, d] = await newQuestions(s, 4)
    await putIn(s.midterm, c, { points: 2.5 })
    await putIn(s.midterm, a, { points: 3 })
    await putIn(s.midterm, b)
    await putIn(s.midterm, d, { state: 'DROPPED' })
    await db.question.update({ where: { id: b }, data: { hiddenAt: NOW } })
    await newVersion(s, a, content())
    const demo = await newExam(s.offeringId)
    await putIn(demo, c, { points: 7 })
    expect(await copy(teacher(s), demo, s.midterm)).toEqual({ success: true, data: { added: 1 } })
    expect((await inside(demo)).map((row) => [row.questionId, row.version, row.points.toString()])).toEqual([[c, 1, '7'], [a, 2, '3']])
    expect(await copy(teacher(s), s.final, s.midterm)).toEqual({ success: true, data: { added: 2 } })
    expect(await order(s.final)).toEqual([c, a])
    expect(await unchanged(() => copy(teacher(s), demo, demo))).toEqual({ success: true, data: { added: 0 } })
  })

  it('refuses an exam that the user may not open, and one of another subject', async () => {
    const [s, other] = [await school(), await school()]
    await published(other, 1)
    for (const from of [other.midterm, randomUUID()]) {
      expect(result(await unchanged(() => copy(teacher(s), s.midterm, from)))).toBe('auth.actionForbidden')
      expect(result(await unchanged(() => copy(admin(s), s.midterm, from)))).toBe('academics.staleData')
    }
    // Another offering of the same subject: admin may, this teacher does not teach it
    const { academicYearId } = await db.offering.findUniqueOrThrow({ where: { id: s.offeringId } })
    const second = await db.offering.create({ data: { subjectId: s.subjectId, academicYearId, semester: 'SECOND' } })
    const exam = await newExam(second.id)
    await putIn(exam, await newQuestion(s))
    expect(result(await unchanged(() => copy(teacher(s), s.midterm, exam)))).toBe('auth.actionForbidden')
    expect(result(await copy(admin(s), s.midterm, exam))).toBe('saved')
  })

  it('needs W28 after the first start', async () => {
    const s = await school()
    await published(s, 1)
    await putIn(s.final, await newQuestion(s))
    starts(s.midterm, s.students[0])
    expect(result(await unchanged(() => copy(teacher(s, DURING), s.midterm, s.final)))).toBe('W28 admin only')
    await confirm('W28', (confirmed) => copy(admin(s, DURING), s.midterm, s.final, confirmed))
  })
})

describe('removeQuestion (8.8, 10.5)', () => {
  const remove = (ctx: ChangeContext, examId: string, examQuestionId: string, take = true, confirmed: string[] = []) =>
    removeQuestion(ctx, { examId, examQuestionId, take, confirmed })
  const state = async (id: string) => (await db.examQuestion.findUniqueOrThrow({ where: { id } })).state

  it('before the first start it is dropped, and added again in the same row at the end', async () => {
    const s = await school()
    const [a, b] = await newQuestions(s, 2)
    const row = await putIn(s.midterm, a, { points: 5 })
    await putIn(s.midterm, b)
    const before = await bank()
    const { data, entries } = await entriesOf(() => Promise.all([remove(teacher(s), s.midterm, row), remove(teacher(s), s.midterm, row)]))
    expect(data.map(result)).toEqual(['saved', 'saved'])
    expect(entries).toEqual([entry(s, 'exam_questions_changed', { removed: [a] })])
    expect(await state(row)).toBe('DROPPED')
    expect(result(await unchanged(() => remove(teacher(s), s.midterm, row, false)))).toBe('academics.staleData')
    await saved(add(teacher(s), s.midterm, [a]))
    expect((await inside(s.midterm)).map(({ id, questionId, points }) => [id === row, questionId, points.toString()])).toEqual([[false, b, '1'], [true, a, '1']])
    expect(await bank()).toEqual(before)
    await failsWithItsAuditEntry(admin(s), (ctx) => remove(ctx, s.midterm, row))
  })

  it('after the first start it stays for admin, and "undo" brings it back to its place', async () => {
    const s = await school()
    const [a, b] = await published(s, 2)
    const [row] = await inside(s.midterm)
    starts(s.midterm, s.students[0])
    const { entries } = await entriesOf(() => confirm('W28', (confirmed) => remove(admin(s, DURING), s.midterm, row.id, true, confirmed)))
    expect(entries).toMatchObject([{ action: 'exam_corrected', details: { removed: [a] } }])
    expect(await state(row.id)).toBe('REMOVED')
    expect(await unchanged(() => add(admin(s, DURING), s.midterm, [a]))).toEqual({ success: true, data: { added: 0 } })
    expect(result(await unchanged(() => remove(teacher(s, DURING), s.midterm, row.id, false)))).toBe('W28 admin only')
    const back = await entriesOf(() => confirm('W28', (confirmed) => remove(admin(s, DURING), s.midterm, row.id, false, confirmed)))
    expect(back.entries).toMatchObject([{ action: 'exam_corrected', details: { returned: [a] } }])
    expect(await order(s.midterm)).toEqual([a, b])
  })

  it('the last question of a published exam stays, also when two are removed at the same time (9.6)', async () => {
    const s = await school()
    await published(s, 2)
    const rows = await inside(s.midterm)
    const both = await Promise.all(rows.map((row) => remove(teacher(s), s.midterm, row.id)))
    expect(both.map(result).sort()).toEqual(['exams.cannotPublish', 'saved'])
    expect(both.find((outcome) => !outcome.success)).toMatchObject({ params: { list: 'الأسئلة' } })
    await db.exam.update({ where: { id: s.midterm }, data: { publishedAt: null } })
    expect(result(await remove(teacher(s), s.midterm, (await inside(s.midterm))[0].id))).toBe('saved')
  })

  it('refuses "undo" beyond 200 questions, and a question of another exam', async () => {
    const s = await school()
    const ids = await newQuestions(s, 201)
    await db.examQuestion.createMany({
      data: ids.map((questionId, i) => ({
        examId: s.midterm, questionId, version: 1, position: i, points: 1, state: i ? 'IN' : 'REMOVED', addedAt: NOW,
      })),
    })
    const row = await db.examQuestion.findFirstOrThrow({ where: { examId: s.midterm, state: 'REMOVED' } })
    expect(result(await unchanged(() => remove(admin(s), s.midterm, row.id, false)))).toBe('exams.tooManyQuestions')
    const foreign = await putIn(s.final, ids[0])
    for (const id of [foreign, randomUUID()]) expect(result(await unchanged(() => remove(admin(s), s.midterm, id)))).toBe('academics.staleData')
  })
})

describe('moveQuestion (8.8, 8.12)', () => {
  const move = (ctx: ChangeContext, examId: string, examQuestionId: string, neighbourId: string, up: boolean, confirmed: string[] = []) =>
    moveQuestion(ctx, { examId, examQuestionId, neighbourId, up, confirmed })

  it('moves up and down, and a request that arrives twice moves once', async () => {
    const s = await school()
    const [a, b, c] = await newQuestions(s, 3)
    const [x, y, z] = [await putIn(s.midterm, a), await putIn(s.midterm, b), await putIn(s.midterm, c)]
    const { data, entries } = await entriesOf(() => Promise.all([move(teacher(s), s.midterm, z, y, true), move(teacher(s), s.midterm, z, y, true)]))
    expect(data.map(result)).toEqual(['saved', 'saved'])
    expect(await order(s.midterm)).toEqual([a, c, b])
    expect(entries).toEqual([entry(s, 'exam_questions_changed', { moved: [c, b] })])
    await saved(move(admin(s), s.midterm, x, z, false))
    expect(await order(s.midterm)).toEqual([c, a, b])
    // No neighbours any more, itself, dropped, or of another exam
    await db.examQuestion.update({ where: { id: y }, data: { state: 'DROPPED' } })
    const foreign = await putIn(s.final, a)
    for (const [one, other] of [[x, y], [x, x], [x, foreign], [randomUUID(), x]]) {
      expect(result(await unchanged(() => move(admin(s), s.midterm, one, other, true)))).toBe('academics.staleData')
    }
    await failsWithItsAuditEntry(admin(s), (ctx) => move(ctx, s.midterm, x, z, true))
  })

  it('jumps over a removed question, and of two moves at the same time the second one finds an old page', async () => {
    const s = await school()
    const ids = await newQuestions(s, 4)
    const rows: string[] = []
    for (const [i, id] of ids.entries()) rows.push(await putIn(s.midterm, id, { state: i === 1 ? 'REMOVED' : 'IN' }))
    await saved(move(admin(s), s.midterm, rows[2], rows[0], true))
    expect(await order(s.midterm)).toEqual([ids[2], ids[0], ids[3]])
    const both = await Promise.all([move(admin(s), s.midterm, rows[2], rows[0], false), move(teacher(s), s.midterm, rows[3], rows[0], true)])
    expect(both.map(result).sort()).toEqual(['academics.staleData', 'saved'])
  })

  it('needs W28 after the first start', async () => {
    const s = await school()
    await published(s, 2)
    const [a, b] = await inside(s.midterm)
    starts(s.midterm, s.students[0])
    expect(result(await unchanged(() => move(teacher(s, DURING), s.midterm, b.id, a.id, true)))).toBe('W28 admin only')
    await confirm('W28', (confirmed) => move(admin(s, DURING), s.midterm, b.id, a.id, true, confirmed))
  })
})

describe('setPoints (8.7, 8.12)', () => {
  const set = (ctx: ChangeContext, examId: string, seen: Record<string, string>, points: string, confirmed: string[] = []) =>
    setPoints(ctx, { examId, seen, points, confirmed })

  it('for one question and for all, with old and new points', async () => {
    const s = await school()
    const [a, b] = await newQuestions(s, 2)
    const [x, y] = [await putIn(s.midterm, a), await putIn(s.midterm, b, { points: 2.5 })]
    const { entries } = await entriesOf(async () => {
      await saved(set(teacher(s), s.midterm, { [x]: '1' }, '2.50'))
      await saved(set(teacher(s), s.midterm, { [x]: '2.5', [y]: '2.50' }, '2.5')) // Nothing new
      await saved(set(teacher(s), s.midterm, { [x]: '2.5', [y]: '2.5' }, '0.01'))
    })
    expect((await inside(s.midterm)).map((row) => row.points.toString())).toEqual(['0.01', '0.01'])
    expect(entries).toHaveLength(2)
    expect(entries).toContainEqual(entry(s, 'exam_questions_changed', { points: [{ questionId: a, old: '1', new: '2.50' }] }))
    expect(entries).toContainEqual(entry(s, 'exam_questions_changed', {
      points: [{ questionId: a, old: '2.5', new: '0.01' }, { questionId: b, old: '2.5', new: '0.01' }],
    }))
    await failsWithItsAuditEntry(admin(s), (ctx) => set(ctx, s.midterm, { [x]: '0.01' }, '3'))
  })

  it('refuses wrong points and questions that are not in this exam', async () => {
    const s = await school()
    const [a, b] = await newQuestions(s, 2)
    const x = await putIn(s.midterm, a)
    for (const points of ['', '0', '100.01', '1.234', '-1', 'x']) {
      expect(await unchanged(() => set(admin(s), s.midterm, { [x]: '1' }, points))).toEqual({ success: false, error: 'exams.pointsInvalid', field: 'points' })
    }
    const dropped = await putIn(s.midterm, b, { state: 'DROPPED' })
    for (const id of [dropped, await putIn(s.final, a), randomUUID()]) {
      expect(result(await unchanged(() => set(admin(s), s.midterm, { [x]: '1', [id]: '1' }, '3')))).toBe('academics.staleData')
    }
  })

  it('two people change the same points: the second one finds an old page. The same wish is fine', async () => {
    const s = await school()
    const x = await putIn(s.midterm, await newQuestion(s))
    const race = await Promise.all([set(admin(s), s.midterm, { [x]: '1' }, '2'), set(teacher(s), s.midterm, { [x]: '1' }, '3')])
    expect(race.map(result).sort()).toEqual(['academics.staleData', 'saved'])
    const now = (await inside(s.midterm))[0].points.toString()
    expect(result(await unchanged(() => set(teacher(s), s.midterm, { [x]: '1' }, now)))).toBe('saved')
  })

  it('needs W28 and W35', async () => {
    const s = await school()
    await published(s, 1)
    const [{ id }] = await inside(s.midterm)
    starts(s.midterm, s.students[0])
    expect(result(await unchanged(() => set(teacher(s, DURING), s.midterm, { [id]: '1' }, '2')))).toBe('W28 admin only')
    await confirm('W28 W35', (confirmed) => set(admin(s, RELEASED), s.midterm, { [id]: '1' }, '2', confirmed))
  })
})

it('a cancelled exam takes no change of its questions (10.9)', async () => {
  const s = await school()
  const [a, b] = await published(s, 2)
  const [x, y] = await inside(s.midterm)
  await publish(s.midterm, { cancelledAt: NOW })
  const extra = await newQuestion(s)
  const base = { examId: s.midterm, confirmed: [] }
  const all = await unchanged(() => Promise.all([
    addQuestions(admin(s), { ...base, questionIds: [extra] }), copyQuestions(admin(s), { ...base, fromExamId: s.final }),
    removeQuestion(admin(s), { ...base, examQuestionId: x.id, take: true }),
    moveQuestion(admin(s), { ...base, examQuestionId: y.id, neighbourId: x.id, up: true }), setPoints(admin(s), { ...base, seen: { [x.id]: '1' }, points: '2' }),
  ]))
  expect(all.map(result)).toEqual(Array(5).fill('academics.staleData'))
  expect(await order(s.midterm)).toEqual([a, b])
})

describe('the actions', () => {
  const target = { target: 'examId', teacher: true } as const
  describe('addQuestionsAction', () => {
    itIsAnExamAction(addQuestionsAction, async (s) => ({ examId: s.midterm, questionIds: await newQuestions(s, 1), confirmed: [] }), {
      ...target, wrong: [{ questionIds: [] }, { questionIds: ['x'] }, { questionIds: Array.from({ length: 201 }, () => randomUUID()) }, { points: '5' }],
    })
  })
  it('addQuestionsAction finds a question that is in the exam, also when its ID was sent in capital letters', async () => {
    const s = await school()
    const id = await newQuestion(s)
    await putIn(s.midterm, id)
    await logIn(s.teacher)
    const outcome = await addQuestionsAction({ examId: s.midterm, questionIds: [id.toUpperCase()], confirmed: [] })
    expect(outcome).toEqual({ success: true, data: { added: 0 } })
  })
  describe('copyQuestionsAction', () => {
    itIsAnExamAction(copyQuestionsAction, async (s) => {
      await putIn(s.final, await newQuestion(s))
      return { examId: s.midterm, fromExamId: s.final, confirmed: [] }
    }, { ...target, wrong: [{ fromExamId: 'x' }] })
  })
  const two = async (s: School) => [await putIn(s.midterm, await newQuestion(s)), await putIn(s.midterm, await newQuestion(s))]
  describe('removeQuestionAction', () => {
    itIsAnExamAction(removeQuestionAction, async (s) => ({ examId: s.midterm, examQuestionId: (await two(s))[0], take: true, confirmed: [] }), {
      ...target, wrong: [{ take: 'x' }, { examQuestionId: 'x' }],
    })
  })
  describe('moveQuestionAction', () => {
    itIsAnExamAction(moveQuestionAction, async (s) => {
      const [neighbourId, examQuestionId] = await two(s)
      return { examId: s.midterm, examQuestionId, neighbourId, up: true, confirmed: [] }
    }, { ...target, wrong: [{ up: undefined }, { neighbourId: 'x' }] })
  })
  describe('setPointsAction', () => {
    itIsAnExamAction(setPointsAction, async (s) => ({ examId: s.midterm, seen: { [(await two(s))[0]]: '1' }, points: '٢٫٥', confirmed: [] }), {
      ...target, wrong: [{ seen: {} }, { seen: { x: '1' } }, { seen: { [randomUUID()]: 'x' } }, { points: 5 }],
    })
  })
})
