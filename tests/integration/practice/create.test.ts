import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { codes, saved, tally, user } from '../academics/world'
import { as, content, newExam, newQuestion, newVersion, published, publish, putIn, school } from '../exams/world'
import { waitingForLocks } from '../setup/locks'
import { pickForPractice } from '@/lib/db/queries/practice-questions'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import { after, bank, banks, DAY, everythingOf, HOUR, LIMIT, made, make, NOW, older, questionsOf, save, student } from './world'

/** Runs it, and shows that it saved nothing for this student */
async function savesNothing<T>(id: string, run: () => Promise<T>): Promise<T> {
  const before = await everythingOf(id)
  const result = await run()
  expect(await everythingOf(id)).toEqual(before)
  return result
}

describe('the questions (1.5 to 1.7)', () => {
  it('are random ones of the subject that are not hidden, in their present version, also those of exams', async () => {
    const s = await school(1)
    const [id] = s.students
    const ids = await bank(s, 5)
    const hidden = await newQuestion(s, content(), { hiddenAt: NOW })
    await bank(await school(0), 5) // Another subject
    await newVersion(s, ids[0], content())
    await putIn(s.final, ids[1]) // A draft
    await putIn(await newExam(s.offeringId), ids[2])
    await putIn(s.midterm, ids[3])
    await publish(s.midterm)

    const practice = await made(id, s.subjectId)
    const rows = await db.practiceQuestion.findMany({ where: { practiceExamId: practice }, orderBy: { place: 'asc' } })
    expect(rows.map(({ questionId }) => questionId).sort()).toEqual(ids.toSorted())
    expect(rows.map(({ questionId }) => questionId)).not.toContain(hidden)
    expect(rows.map(({ place, optionKey }) => [place, optionKey])).toEqual([1, 2, 3, 4, 5].map((place) => [place, null]))
    expect(rows.find(({ questionId }) => questionId === ids[0])!.version).toBe(2)
    expect(await db.practiceExam.findUniqueOrThrow({ where: { id: practice } })).toEqual({
      id: practice, studentId: id, subjectId: s.subjectId, day: DAY, dayNumber: 1, questionCount: 5, createdAt: NOW,
      submittedAt: null, score: null, replacedAt: null,
    })
    expect(await db.auditLog.count({ where: { userId: id } })).toBe(0) // 8.3
  })

  it('have the same chance, whether they are in an exam or not (1.5, 12.6)', async () => {
    const s = await school(1)
    const ids = await bank(s, 12)
    const inExam = ids.slice(0, 6)
    for (const id of inExam) await putIn(s.midterm, id)
    await publish(s.midterm)

    // 30 times 5 of 12: a question that never comes has a chance of one in ten million
    const picked = new Set<string>()
    let onlyOfExam = 0
    for (let i = 0; i < 30; i++) {
      const rows = await pickForPractice(db, s.subjectId, 5)
      for (const { id } of rows) picked.add(id)
      if (rows.every(({ id }) => inExam.includes(id))) onlyOfExam += 1
    }
    expect([...picked].sort()).toEqual(ids.toSorted())
    expect(onlyOfExam).toBeLessThan(10) // Expected: one in 132
  })

  it('are asked for when there are fewer, and refused below 5', async () => {
    const s = await school(1)
    const [id] = s.students
    expect(codes(await savesNothing(id, () => make(student(id), s.subjectId)))).toBe('practice.notEnough') // Empty
    await bank(s, 4)
    expect(codes(await savesNothing(id, () => make(student(id), s.subjectId)))).toBe('practice.notEnough')
    await bank(s, 4)
    expect(await savesNothing(id, () => make(student(id), s.subjectId, { count: 9 }))).toEqual({ success: true, data: { ask: 'FEWER', count: 8 } })
    expect(await questionsOf(await made(id, s.subjectId, NOW, { count: 8 }))).toHaveLength(8)
  })
})

describe('one unfinished practice exam in a subject (1.11)', () => {
  it('asks first, and ends the old one after the confirmation', async () => {
    const s = await banks(1, 5)
    const [subjectId] = s.subjects
    const first = await made(s.student, subjectId)
    const ask = { success: true, data: { ask: 'UNFINISHED', unfinishedId: first } }
    expect(await savesNothing(s.student, () => make(student(s.student), subjectId))).toEqual(ask)
    // The confirmation of another one, for example from an old page
    expect(await savesNothing(s.student, () => make(student(s.student), subjectId, { ends: randomUUID() }))).toEqual(ask)
    const second = await made(s.student, subjectId, after(1), { ends: first })
    expect(await db.practiceExam.findUniqueOrThrow({ where: { id: first } })).toMatchObject({ replacedAt: after(1), submittedAt: null, score: null })
    expect(codes(await save(s.student, first, [[1, 1]], true, after(2)))).toBe('practice.over')

    // Its time is over, so there is nothing to ask
    expect(await make(student(s.student, after(24 * HOUR)), subjectId)).toEqual({ success: true, data: { ask: 'UNFINISHED', unfinishedId: second } })
    const third = await made(s.student, subjectId, after(24 * HOUR + 1))
    // A submitted one is not unfinished
    await saved(save(s.student, third, [], true, after(24 * HOUR + 2)))
    await made(s.student, subjectId, after(24 * HOUR + 3))
  })

  it('creates one when the form is sent twice, and refuses the ID of another student', async () => {
    const [a, b] = [await banks(1, 5), await banks(1, 5)]
    const id = await made(a.student, a.subjects[0])
    expect(await savesNothing(a.student, () => make(student(a.student), a.subjects[0], { id }))).toEqual({ success: true, data: { id } })
    expect(codes(await savesNothing(b.student, () => make(student(b.student), b.subjects[0], { id })))).toBe('auth.actionForbidden')
  })
})

describe('the limit of a day (1.8 to 1.10)', () => {
  it('counts every created one until the end of the day in Hebron', async () => {
    const s = await banks(2, 5)
    const [first, second] = s.subjects
    const at = (time: string) => new Date(`2026-11-01T${time}Z`)
    await older(s.student, first, 1)
    const unfinished = await made(s.student, first, NOW, { limit: 2 })
    const refused = await savesNothing(s.student, () => make(student(s.student, at('21:59:59.999')), second, { limit: 2 }))
    expect(refused).toEqual({ success: false, error: 'practice.dayLimit', params: { count: '2' } })
    await saved(save(s.student, unfinished, [[1, 1]])) // Still usable
    await made(s.student, second, at('22:00'), { limit: 2 }) // Midnight in Hebron
    const next = await db.practiceExam.findFirstOrThrow({ where: { studentId: s.student, subjectId: second } })
    expect([next.day.toISOString().slice(0, 10), next.dayNumber]).toEqual(['2026-11-02', 1])
  })

  it('is never passed by requests at the same moment', async () => {
    const s = await banks(6, 5)
    await older(s.student, s.subjects[0], LIMIT - 3)
    const id = randomUUID()
    const twice = [0, 1, 2].map(() => make(student(s.student), s.subjects[0], { id }))
    const others = s.subjects.slice(1).flatMap((subjectId) => [0, 1, 2].map(() => make(student(s.student), subjectId)))
    const all = [...twice, ...others, ...[0, 1, 2].map(() => make(student(s.student), s.subjects[0]))] // 21 requests
    const outcomes = await Promise.all(all)
    expect(await db.practiceExam.count({ where: { studentId: s.student } })).toBe(LIMIT)
    const unfinished = await db.practiceExam.groupBy({ by: ['subjectId'], where: { studentId: s.student, submittedAt: null }, _count: true })
    expect(unfinished.map(({ _count }) => _count)).toEqual([1, 1, 1])
    expect(Object.keys(tally(outcomes)).sort()).toEqual(['practice.dayLimit', 'saved'])
  })

  it('leaves one unfinished when two pages create at the same moment', async () => {
    const s = await banks(1, 5)
    const outcomes = await Promise.all([0, 1, 2, 3].map(() => make(student(s.student), s.subjects[0])))
    expect(outcomes.filter((o) => o.success && 'id' in o.data)).toHaveLength(1)
    expect(outcomes.filter((o) => o.success && 'ask' in o.data)).toHaveLength(3)
    expect(await db.practiceExam.count({ where: { studentId: s.student } })).toBe(1)
  })
})

describe('who can create one', () => {
  it('is only a student of the subject, with one answer for a foreign and an unknown subject (7.3)', async () => {
    const [a, b] = [await banks(1, 5), await banks(1, 5)]
    const refused = { success: false, error: 'auth.actionForbidden' }
    for (const subjectId of [b.subjects[0], randomUUID()]) {
      expect(await savesNothing(a.student, () => make(student(a.student), subjectId))).toEqual(refused)
    }
    expect(await make(as(a.admin, 'ADMIN', NOW), a.subjects[0])).toEqual(refused)
    expect(await make(as(await user('TEACHER'), 'TEACHER', NOW), a.subjects[0])).toEqual(refused)
    expect(await make({ actor: 'automatic', ipAddress: null, clock: () => NOW }, a.subjects[0])).toEqual(refused)
  })
})

it('an exam that starts while the request waits decides (2.5, 7.8)', async () => {
  const s = await school(1)
  const [id] = s.students
  await bank(s, 5)
  await published(s, 1)
  const START = new Date('2026-11-10T09:00:00Z')
  let now = after(-1, START)
  let waiting: ReturnType<typeof make> | undefined
  await db.$transaction(async (tx) => {
    await waitForKeys(tx, [`practice:${id}`])
    waiting = make({ ...student(id), clock: () => now }, s.subjectId)
    await waitingForLocks(1)
    now = START
  })
  expect(await waiting).toMatchObject({ error: 'practice.openExam', params: { exam: 'امتحان نصفي' } })
  expect(await db.practiceExam.count({ where: { studentId: id } })).toBe(0)
  await made(id, s.subjectId, after(-1, START))
})
