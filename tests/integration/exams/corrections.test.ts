import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { addNewQuestionAction, correctQuestionAction, refreshQuestionAction } from '@/app/actions/exam-questions'
import type { ChangeContext } from '@/lib/academics'
import { db } from '@/lib/db'
import { loadVersion } from '@/lib/db/queries/question-versions'
import { addNewQuestion, addQuestions, correctQuestion, refreshQuestion } from '@/lib/exams'
import { editQuestion, type Content, type SaveOutcome } from '@/lib/question-bank'
import { entriesOf, failsWithItsAuditEntry, unchanged } from '../academics/world'
import { itIsAnExamAction } from './action-checks'
import {
  as, content, newExam, newQuestion, newQuestions, newVersion, published, putIn, result, school, starts, T, type School,
} from './world'

const NOW = T('11-01T08:00')
const DURING = T('11-10T10:00')
const RELEASED = T('11-12T09:00')
const admin = (s: School, now = NOW) => as(s.admin, 'ADMIN', now)
const teacher = (s: School, now = NOW) => as(s.teacher, 'TEACHER', now)
const row = (id: string) => db.examQuestion.findUniqueOrThrow({ where: { id } })
const bankVersion = async (id: string) => (await db.question.findUniqueOrThrow({ where: { id } })).version
const versions = (questionId: string) => db.questionVersion.findMany({ where: { questionId }, orderBy: { number: 'asc' } })
const prints = (outcome: SaveOutcome<unknown>) => ('warnings' in outcome ? outcome.warnings.map((g) => g.fingerprint) : [])

/** Like confirm() of the academic tests: nothing is saved before admin confirms exactly these warnings */
async function confirm<T>(expected: string, run: (confirmed: string[]) => Promise<SaveOutcome<T>>): Promise<T> {
  const first = await unchanged(() => run([]))
  expect(result(first)).toBe(expected)
  expect(await unchanged(() => run(['0'.repeat(64)]))).toEqual(first)
  const outcome = await run(prints(first))
  if (!outcome.success) throw new Error(result(outcome))
  return outcome.data
}

/** A published midterm with one question, which is also in a demo exam */
async function ready(c: Content = content()) {
  const s = await school()
  await published(s, 1)
  const questionId = await newQuestion(s, c)
  const id = await putIn(s.midterm, questionId)
  const demo = await newExam(s.offeringId)
  const other = await putIn(demo, questionId)
  return { s, c, questionId, id, demo, other }
}
type Extra = { seenVersion?: number; bankVersion?: number | null; addAnyway?: boolean; confirmed?: string[] }
/** Like a page that shows version 1 and has the box "also in the bank" ticked */
const correct = (ctx: ChangeContext, w: Awaited<ReturnType<typeof ready>>, c: Content, extra: Extra = {}) =>
  correctQuestion(ctx, {
    examId: w.s.midterm, examQuestionId: w.id, content: c, seenVersion: 1, bankVersion: 1, addAnyway: false, confirmed: [], ...extra,
  })

describe('addNewQuestion (8.5)', () => {
  const add = (ctx: ChangeContext, s: School, id: string, c: Content, confirmed: string[] = [], addAnyway = false) =>
    addNewQuestion(ctx, { examId: s.midterm, id, content: c, addAnyway, confirmed })

  it('adds it to the bank and to the exam, once for two requests', async () => {
    const s = await school()
    const [id, c] = [randomUUID(), content()]
    const { data, entries } = await entriesOf(() => Promise.all([add(teacher(s), s, id, c), add(teacher(s), s, id, c)]))
    expect(data.map(result)).toEqual(['saved', 'saved'])
    expect(await db.examQuestion.findMany({ where: { examId: s.midterm } })).toMatchObject([{ questionId: id, version: 1, position: 1, state: 'IN' }])
    expect(await loadVersion(db, id)).toMatchObject({ text: c.text, options: c.options })
    expect(entries).toHaveLength(2)
    expect(entries).toContainEqual({ userId: s.teacher, action: 'question_created', details: { subjectId: s.subjectId, questionId: id } })
    const details = { examId: s.midterm, offeringId: s.offeringId, added: [id] }
    expect(entries).toContainEqual({ userId: s.teacher, action: 'exam_questions_changed', details })
    expect(JSON.stringify(entries)).not.toContain(c.text)
    await failsWithItsAuditEntry(admin(s), (ctx) => add(ctx, s, randomUUID(), content()))
  })

  it('changes the bank and the exam, or nothing', async () => {
    const s = await school()
    await published(s, 1)
    const c = content('ما حكم النية؟')
    await newQuestion(s, c)
    const make = (extra: Partial<Content>, addAnyway = false) => add(teacher(s), s, randomUUID(), { ...c, ...extra }, [], addAnyway)
    expect(result(await unchanged(() => make({ text: ' ' })))).toBe('questionBank.textRequired')
    expect(await unchanged(() => make({}, true))).toMatchObject({ reason: 'duplicate', question: { text: c.text } })
    expect(result(await unchanged(() => make({ text: 'ما حُكم النية؟' })))).toBe('similar')
    expect(result(await make({ text: 'ما حُكم النية؟' }, true))).toBe('saved')

    // Warnings and the limit of 200 take the question out of the bank again
    await starts(s.midterm, s.students[0])
    expect(result(await unchanged(() => add(teacher(s, DURING), s, randomUUID(), content())))).toBe('W28 admin only')
    const id = randomUUID()
    const text = content()
    await confirm('W28 W35', (confirmed) => add(admin(s, RELEASED), s, id, text, confirmed))
    const full = await school()
    await addQuestions(admin(full), { examId: full.midterm, questionIds: await newQuestions(full, 200), confirmed: [] })
    expect(result(await unchanged(() => add(admin(full), full, randomUUID(), content())))).toBe('exams.tooManyQuestions')
  })
})

describe('correctQuestion before the first start (8.10)', () => {
  it('saves a new version in the bank and uses it here. Other exams never change', async () => {
    const w = await ready()
    const c = content()
    // Also when the page asks for "only in this exam"
    const { data, entries } = await entriesOf(() => correct(teacher(w.s), w, c, { bankVersion: null }))
    expect(data).toEqual({ success: true, data: { version: 2 } })
    expect([(await row(w.id)).version, await bankVersion(w.questionId), (await row(w.other)).version]).toEqual([2, 2, 1])
    expect(await versions(w.questionId)).toMatchObject([{ number: 1, onlyForExamId: null }, { number: 2, text: c.text, onlyForExamId: null }])
    expect((await row(w.id)).textCorrectedAt).toBeNull()
    expect(entries).toHaveLength(2)
    const updated = [{ questionId: w.questionId, old: 1, new: 2 }]
    expect(entries).toContainEqual({
      userId: w.s.teacher, action: 'exam_questions_changed', details: { examId: w.s.midterm, offeringId: w.s.offeringId, updated },
    })
    expect(entries).toContainEqual({
      userId: w.s.teacher, action: 'question_updated',
      details: { subjectId: w.s.subjectId, questionId: w.questionId, old: { version: 1 }, new: { version: 2 } },
    })
    expect(JSON.stringify(entries)).not.toContain(c.text)
    // Sent twice, from the old page: nothing new
    expect(await unchanged(() => correct(teacher(w.s), w, c))).toEqual({ success: true, data: { version: 2 } })
    await failsWithItsAuditEntry(admin(w.s), (ctx) => correct(ctx, w, content(), { seenVersion: 2, bankVersion: 2 }))
  })

  it('does not overwrite a version of the bank that the page did not show (F6)', async () => {
    const w = await ready()
    const newer = content()
    await editQuestion(teacher(w.s), { id: w.questionId, seenVersion: 1, content: newer, addAnyway: false })
    const c = content()
    for (const bankVersion of [1, null]) {
      const outcome = await unchanged(() => correct(teacher(w.s), w, c, { bankVersion }))
      expect(outcome).toMatchObject({ reason: 'changedInBank', question: { version: 2, text: newer.text } })
    }
    expect(await correct(teacher(w.s), w, c, { bankVersion: 2 })).toEqual({ success: true, data: { version: 3 } })
    expect([(await row(w.id)).version, await bankVersion(w.questionId)]).toEqual([3, 3])
  })

  it('takes the version of the bank when it already has this content', async () => {
    const w = await ready()
    const c = content()
    await newVersion(w.s, w.questionId, c)
    expect(await correct(teacher(w.s), w, c)).toEqual({ success: true, data: { version: 2 } })
    expect(await versions(w.questionId)).toHaveLength(2)
  })

  it('two people correct the same question: the second one gets the version of the first', async () => {
    const w = await ready()
    const texts = [content(), content()]
    const both = await Promise.all([correct(admin(w.s), w, texts[0]), correct(teacher(w.s), w, texts[1])])
    expect(both.map(result).sort()).toEqual(['changed', 'saved'])
    const winner = texts[both.findIndex((outcome) => outcome.success)]
    expect(both.find((outcome) => !outcome.success)).toMatchObject({ question: { version: 2, text: winner.text } })
  })

  it('refuses wrong values, a twin, and a question that is not in this exam', async () => {
    const w = await ready()
    const twin = content()
    await newQuestion(w.s, twin)
    expect(result(await unchanged(() => correct(admin(w.s), w, { ...w.c, options: ['أ', 'أ', 'ب', 'ج'] })))).toBe('questionBank.equalOptions')
    expect(result(await unchanged(() => correct(admin(w.s), w, twin)))).toBe('duplicate')
    expect(result(await unchanged(() => correct(admin(w.s), w, { ...twin, options: w.c.options })))).toBe('similar')
    expect(result(await correct(admin(w.s), w, { ...twin, options: w.c.options }, { addAnyway: true }))).toBe('saved')
    for (const id of [w.other, randomUUID()]) expect(result(await unchanged(() => correct(admin(w.s), { ...w, id }, content())))).toBe('academics.staleData')
    await db.examQuestion.update({ where: { id: w.id }, data: { state: 'DROPPED' } })
    expect(result(await unchanged(() => correct(admin(w.s), w, content(), { seenVersion: 2 })))).toBe('academics.staleData')
  })
})

describe('correctQuestion after the first start (10.4)', () => {
  const started = async (c?: Content) => {
    const w = await ready(c)
    await starts(w.s.midterm, w.s.students[0])
    return w
  }

  it('only in this exam, or also in the bank', async () => {
    for (const inBank of [false, true]) {
      const w = await started()
      const c = content()
      const extra = { bankVersion: inBank ? 1 : null }
      expect(result(await unchanged(() => correct(teacher(w.s, DURING), w, c, extra)))).toBe('W28 admin only')
      const { data, entries } = await entriesOf(() => confirm('W28', (confirmed) => correct(admin(w.s, DURING), w, c, { ...extra, confirmed })))
      expect(data).toEqual({ version: 2 })
      expect([(await row(w.id)).version, await bankVersion(w.questionId), (await row(w.other)).version]).toEqual([2, inBank ? 2 : 1, 1])
      expect((await versions(w.questionId))[1].onlyForExamId).toBe(inBank ? null : w.s.midterm)
      expect((await row(w.id)).textCorrectedAt).toEqual(DURING)
      expect((await db.exam.findUniqueOrThrow({ where: { id: w.s.midterm } })).correctedAt).toEqual(DURING)
      expect(entries).toHaveLength(inBank ? 2 : 1)
      const corrected = [{ questionId: w.questionId, old: 1, new: 2 }]
      expect(entries).toContainEqual({
        userId: w.s.admin, action: 'exam_corrected',
        details: { examId: w.s.midterm, offeringId: w.s.offeringId, corrected, warnings: [{ code: 'W28', params: {} }] },
      })
    }
  })

  it('W28 and W35 after the release, and only the correct answer gives no sign for students', async () => {
    const w = await started()
    await confirm('W28 W35', (confirmed) => correct(admin(w.s, RELEASED), w, { ...w.c, correct: 3 }, { confirmed }))
    expect(await row(w.id)).toMatchObject({ version: 2, textCorrectedAt: null })
  })

  it('does not overwrite an unknown version of the bank, but corrects only the exam', async () => {
    const w = await started()
    const newer = content()
    await newVersion(w.s, w.questionId, newer)
    const c = content()
    expect(await unchanged(() => correct(admin(w.s, DURING), w, c))).toMatchObject({ reason: 'changedInBank', question: { version: 2, text: newer.text } })
    await confirm('W28', (confirmed) => correct(admin(w.s, DURING), w, c, { bankVersion: null, confirmed }))
    expect([(await row(w.id)).version, await bankVersion(w.questionId)]).toEqual([3, 2])
    // Admin saw both, and wants this text in the bank too
    const last = content()
    await confirm('W28', (confirmed) => correct(admin(w.s, DURING), w, last, { seenVersion: 3, bankVersion: 2, confirmed }))
    expect([(await row(w.id)).version, await bankVersion(w.questionId)]).toEqual([4, 4])
  })

  /** The key of each option, by its text */
  const keysOf = async (questionId: string, number: number) => {
    const v = (await loadVersion(db, questionId, number))!
    return { keys: Object.fromEntries(v.options.map((option, i) => [option, v.optionKeys[i]])), correct: v.options[v.optionKeys.indexOf(v.correctKey)] }
  }

  it('an option that moves or is corrected keeps its key, so the answers of students stay with it (10.6)', async () => {
    const w = await started()
    const [a, b, c, d] = w.c.options
    const before = await keysOf(w.questionId, 1)
    const moved = { ...w.c, options: [c, b, a, 'مصحح'], correct: 0 }
    await confirm('W28', (confirmed) => correct(admin(w.s, DURING), w, moved, { bankVersion: null, confirmed }))
    const { keys, correct: right } = await keysOf(w.questionId, 2)
    expect(keys).toEqual({ [a]: before.keys[a], [b]: before.keys[b], [c]: before.keys[c], مصحح: before.keys[d] })
    expect(right).toBe(c)
  })

  it('edits away and back: takes the version of the bank only with the same keys (F5)', async () => {
    const w = await started()
    const [a, b, c, d] = w.c.options
    const step = (options: string[], seenVersion: number) =>
      confirm('W28', (confirmed) => correct(admin(w.s, DURING), w, { ...w.c, options }, { seenVersion, bankVersion: null, confirmed }))
    // Back at once: the same keys, so the exam has the version of the bank again
    expect(await step([a, b, c, 'آخر'], 1)).toEqual({ version: 2 })
    expect(await step([a, b, c, d], 2)).toEqual({ version: 1 })
    // Two options are replaced and come back in each other's place: the keys are exchanged
    expect(await step(['س', 'ص', c, d], 1)).toEqual({ version: 3 })
    expect(await step([b, a, c, d], 3)).toEqual({ version: 4 })
    expect(await step([a, b, c, d], 4)).toEqual({ version: 5 })
    const [bank, exam] = [await keysOf(w.questionId, 1), await keysOf(w.questionId, 5)]
    expect([exam.keys[a], exam.keys[b]]).toEqual([bank.keys[b], bank.keys[a]])
    expect(exam.correct).toBe(bank.correct)
    expect([await bankVersion(w.questionId), (await versions(w.questionId))[4].onlyForExamId]).toEqual([1, w.s.midterm])
    // "Also in the bank" writes nothing there either, because the bank has this text
    await step(['س', 'ص', c, d], 5)
    await confirm('W28', (confirmed) => correct(admin(w.s, DURING), w, w.c, { seenVersion: 6, bankVersion: 1, confirmed }))
    expect(await bankVersion(w.questionId)).toBe(1)
  })
})

describe('refreshQuestion (8.9)', () => {
  const refresh = (ctx: ChangeContext, w: Awaited<ReturnType<typeof ready>>, seenVersion = 1, confirmed: string[] = []) =>
    refreshQuestion(ctx, { examId: w.s.midterm, examQuestionId: w.id, seenVersion, confirmed })

  it('takes the version of the bank, once, and only in this exam', async () => {
    const w = await ready()
    expect(result(await unchanged(() => refresh(teacher(w.s), w)))).toBe('saved') // Nothing new
    await newVersion(w.s, w.questionId, content())
    const { data, entries } = await entriesOf(() => Promise.all([refresh(teacher(w.s), w), refresh(teacher(w.s), w)]))
    expect(data.map(result)).toEqual(['saved', 'saved'])
    expect([(await row(w.id)).version, (await row(w.other)).version]).toEqual([2, 1])
    const updated = [{ questionId: w.questionId, old: 1, new: 2 }]
    expect(entries).toEqual([{
      userId: w.s.teacher, action: 'exam_questions_changed', details: { examId: w.s.midterm, offeringId: w.s.offeringId, updated },
    }])
    await newVersion(w.s, w.questionId, content())
    expect(result(await unchanged(() => refresh(teacher(w.s), w, 1)))).toBe('academics.staleData')
    await failsWithItsAuditEntry(admin(w.s), (ctx) => refreshQuestion(ctx, { examId: w.s.midterm, examQuestionId: w.id, seenVersion: 2, confirmed: [] }))
  })

  it('admin confirms W35, and after the first start it is refused with the text for each role (F4)', async () => {
    const w = await ready()
    await newVersion(w.s, w.questionId, content())
    expect(result(await unchanged(() => refresh(teacher(w.s, RELEASED), w)))).toBe('W35 admin only')
    await starts(w.s.midterm, w.s.students[0])
    expect(result(await unchanged(() => refresh(teacher(w.s, DURING), w)))).toBe('W28 admin only')
    expect(result(await unchanged(() => refresh(admin(w.s, DURING), w)))).toBe('academics.staleData')
    const v = await ready() // Nobody started this one
    await newVersion(v.s, v.questionId, content())
    await confirm('W35', (confirmed) => refresh(admin(v.s, RELEASED), v, 1, confirmed))
    for (const id of [v.other, randomUUID()]) expect(result(await unchanged(() => refresh(admin(v.s), { ...v, id })))).toBe('academics.staleData')
  })
})

it('an exam keeps its version when the bank gets another one, and new exams take the new one (4.3)', async () => {
  const w = await ready()
  await editQuestion(teacher(w.s), { id: w.questionId, seenVersion: 1, content: content(), addAnyway: false })
  await addQuestions(teacher(w.s), { examId: w.s.final, questionIds: [w.questionId], confirmed: [] })
  expect([(await row(w.id)).version, (await row(w.other)).version]).toEqual([1, 1])
  expect(await db.examQuestion.findFirstOrThrow({ where: { examId: w.s.final } })).toMatchObject({ version: 2 })
})

describe('the actions', () => {
  const target = { target: 'examId', teacher: true } as const
  describe('addNewQuestionAction', () => {
    itIsAnExamAction(addNewQuestionAction, (s) => ({ examId: s.midterm, id: randomUUID(), content: content(), addAnyway: false, confirmed: [] }), {
      ...target, wrong: [{ id: 'x' }, { content: { ...content(), correct: 4 } }, { content: { ...content(), options: ['أ'] } }, { points: '5' }],
    })
  })
  describe('correctQuestionAction', () => {
    itIsAnExamAction(correctQuestionAction, async (s) => {
      const examQuestionId = await putIn(s.midterm, await newQuestion(s))
      return { examId: s.midterm, examQuestionId, seenVersion: 1, bankVersion: 1, content: content(), addAnyway: false, confirmed: [] }
    }, { ...target, wrong: [{ bankVersion: undefined }, { seenVersion: 0 }, { alsoInBank: true }, { content: { ...content(), optionKeys: [1, 2, 3, 4] } }] })
  })
  describe('refreshQuestionAction', () => {
    itIsAnExamAction(refreshQuestionAction, async (s) => {
      const id = await newQuestion(s)
      const examQuestionId = await putIn(s.midterm, id)
      await newVersion(s, id, content())
      return { examId: s.midterm, examQuestionId, seenVersion: 1, confirmed: [] }
    }, { ...target, wrong: [{ seenVersion: '1' }] })
  })
})
