import '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { saveIntroAction } from '@/app/actions/exam-intro'
import { db } from '@/lib/db'
import { introQuestions } from '@/lib/db/queries/exam-intro'
import { publishExam, saveIntro, type IntroInput } from '@/lib/exams'
import { setAnswered } from '@/lib/exams/started'
import { entriesOf, failsWithItsAuditEntry, saved, unchanged } from '../academics/world'
import { itIsAnExamAction } from './action-checks'
import { as, newExam, nobodyStarts, publish, published, result, school, starts, T, type School } from './world'

const NOW = T('11-01T08:00')
const terms: IntroInput = { id: null, type: 'CHECKBOXES', text: 'الشروط', boxes: ['قرأت الشروط وأوافق عليها'], required: true }
const room: IntroInput = { id: null, type: 'OPEN', text: 'رقم الغرفة', boxes: [], required: false }
const save = (s: School, seen: string[], questions: IntroInput[], ctx = as(s.admin, 'ADMIN', NOW)) =>
  saveIntro(ctx, { examId: s.midterm, seen, questions })
const rows = (s: School) => db.examIntroQuestion.findMany({ where: { examId: s.midterm } })
const shown = async (s: School) => (await introQuestions(db, s.midterm)).map((row) => row.text)

afterEach(() => {
  nobodyStarts()
  setAnswered(async () => new Set())
})

describe('saveIntro', () => {
  it('saves the list in its order, with IDs only in the entry (16.9)', async () => {
    const s = await school()
    const { data, entries } = await entriesOf(() => save(s, [], [terms, room]))
    if (!data.success) throw new Error(result(data))
    const { ids } = data.data
    const { id: _id, ...content } = terms
    expect(await introQuestions(db, s.midterm)).toMatchObject([{ id: ids[0], position: 0, ...content }, { id: ids[1], position: 1, text: 'رقم الغرفة' }])
    expect(entries).toEqual([{
      userId: s.admin, action: 'exam_intro_changed', details: { examId: s.midterm, offeringId: s.offeringId, old: [], new: ids },
    }])
    // Nothing new: no row and no entry
    expect(await unchanged(() => save(s, ids, [{ ...terms, id: ids[0] }, { ...room, id: ids[1], text: ' رقم الغرفة ' }]))).toEqual({ success: true, data: { ids } })
    await failsWithItsAuditEntry(as(s.admin, 'ADMIN', NOW), (ctx) => save(s, ids, [], ctx))
  })

  it('moves, edits, adds and removes in one save', async () => {
    const s = await school()
    const { ids } = await saved(save(s, [], [terms, room]))
    const before = await introQuestions(db, s.midterm)
    const next = await saved(save(s, ids, [{ ...room, id: ids[1] }, { ...terms, id: ids[0], required: false }, { ...room, text: 'ملاحظات' }]))
    const after = await introQuestions(db, s.midterm)
    expect(after.map((row) => row.id)).toEqual(next.ids)
    expect(next.ids[0]).toBe(ids[1]) // Only moved
    expect(next.ids[1]).not.toBe(ids[0]) // An edit is a new row of the same series
    expect(after[1].seriesId).toBe(before[0].seriesId)
    expect(new Set(after.map((row) => row.seriesId)).size).toBe(3)
    expect(await rows(s)).toHaveLength(3) // Nobody had answered the old one
    await saved(save(s, next.ids, []))
    expect(await rows(s)).toEqual([])
  })

  it('keeps an answered row for its answers, without a warning after a start (16.7)', async () => {
    const s = await school()
    await published(s, 1)
    const { ids } = await saved(save(s, [], [terms, room]))
    starts(s.midterm, s.students[0])
    setAnswered(async (_tx, asked) => new Set(asked.filter((id) => id === ids[0])))
    const next = await saved(save(s, ids, [{ ...terms, id: ids[0], text: 'الشروط الجديدة' }]))
    expect(await shown(s)).toEqual(['الشروط الجديدة'])
    const all = await rows(s)
    expect(all).toHaveLength(2)
    expect(all.find((row) => row.id === ids[0])).toMatchObject({ text: 'الشروط', retiredAt: NOW })
    // A retired one cannot come back
    expect(result(await unchanged(() => save(s, next.ids, [{ ...terms, id: ids[0] }])))).toBe('academics.staleData')
  })

  it('refuses wrong values with the number of the question (16.4)', async () => {
    const s = await school()
    const cases: [Partial<IntroInput>, string][] = [
      [{ text: ' ' }, 'questionBank.textRequired'], [{ boxes: [] }, 'examIntro.boxRequired'], [{ boxes: ['ا'.repeat(501)] }, 'questionBank.tooLong'],
    ]
    for (const [extra, error] of cases) {
      expect(await unchanged(() => save(s, [], [room, { ...terms, ...extra }]))).toEqual({ success: false, error, field: '1' })
    }
    expect(result(await unchanged(() => save(s, [], Array(11).fill(room))))).toBe('examIntro.tooMany')
    expect(result(await save(s, [], Array(10).fill(room)))).toBe('saved')
  })

  it('finds an old page, also with two saves at the same time, and rows of another exam', async () => {
    const [s, other] = [await school(), await school()]
    const both = await Promise.all([save(s, [], [terms]), save(s, [], [room])])
    expect(both.map(result).sort()).toEqual(['academics.staleData', 'saved'])
    expect(await rows(s)).toHaveLength(1)
    const [{ id }] = await rows(s)
    const foreign = (await saved(save(other, [], [terms]))).ids[0]
    for (const [seen, list] of [
      [[], [room]], [[id, foreign], [room]], [[id], [{ ...terms, id: foreign }]], [[id], [{ ...terms, id }, { ...room, id }]],
      [[id], [{ ...terms, id: randomUUID() }]],
    ] as [string[], IntroInput[]][]) expect(result(await unchanged(() => save(s, seen, list)))).toBe('academics.staleData')
  })

  it('only admin, for every exam that is not cancelled, also a demo exam (16.1)', async () => {
    const s = await school()
    const teacher = as(s.teacher, 'TEACHER', NOW)
    const [demo, cancelled] = [await newExam(s.offeringId), await newExam(s.offeringId, { cancelledAt: NOW })]
    for (const examId of [s.midterm, demo]) {
      expect(result(await unchanged(() => saveIntro(teacher, { examId, seen: [], questions: [terms] })))).toBe('auth.actionForbidden')
      expect(result(await saveIntro(as(s.admin, 'ADMIN', NOW), { examId, seen: [], questions: [terms] }))).toBe('saved')
    }
    const input = { examId: cancelled, seen: [], questions: [terms] }
    expect(result(await unchanged(() => saveIntro(as(s.admin, 'ADMIN', NOW), input)))).toBe('academics.staleData')
  })

  it('they are no content of the exam: an exam with only them cannot be published (16.6)', async () => {
    const s = await school()
    await publish(s.midterm, { publishedAt: null })
    await saved(save(s, [], [terms]))
    expect(await publishExam(as(s.admin, 'ADMIN', NOW), { examId: s.midterm })).toMatchObject({ params: { list: 'الأسئلة' } })
  })
})

describe('saveIntroAction', () => {
  itIsAnExamAction(saveIntroAction, (s) => ({ examId: s.midterm, seen: [], questions: [terms, room] }), {
    target: 'examId', teacher: false,
    wrong: [
      { seen: ['x'] }, { questions: [{ ...terms, points: 1 }] }, { questions: [{ ...terms, type: 'CHOICE' }] }, { questions: Array(21).fill(room) },
    ],
  })
})
