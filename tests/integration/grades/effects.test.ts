import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runChange, type Change, type Outcome } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { settleStudents } from '@/lib/grades/automatic'
import { withGradeEffects, type Options } from '@/lib/grades/effects'
import { ACTIVITIES } from '@/lib/grades'
import { lockSubjects } from '@/lib/grades/locks'
import { insertEntry, type Scope } from '@/lib/db/queries/grade-changes'
import { codes, confirm, entriesOf, failsWithItsAuditEntry, fingerprints, passed, saved, unchanged } from '../academics/world'
import {
  asAdmin, asTeacher, enter, factOf, fill, gradeSchool, newMakeup, NOW, parts, release, sit, transfer, type School, type Student,
} from './world'
import { subjectGrade } from '@/lib/grades'
import { ownerDb } from '../setup/owner-db'

vi.mock('@/lib/grades/automatic', () => ({ settleStudents: vi.fn(async () => {}) }))
beforeEach(() => vi.mocked(settleStudents).mockClear())

const done = { success: true as const, data: null }
/** Any change of an offering in the frame. The operations of the site are tested in their own files */
function frame(s: School, change: (c: Change) => Promise<unknown>, options: Partial<Options<null>> & { scope?: Scope; ctx?: ReturnType<typeof asAdmin> } = {}) {
  const { scope = { offeringId: s.c.o['a@1'] }, ctx = asAdmin(s.admin), ...rest } = options
  return (confirmed: string[]) => runChange<null>(ctx, async (c): Promise<Outcome<null>> => {
    await lockSubjects(c, { offeringIds: [s.c.o['a@1']] })
    return withGradeEffects<null>(c, scope, { confirmed, ...rest }, async () => { await change(c); return done })
  }, null)
}
const setActivities = (s: School, student: Student, value: string | null) => async (c: Change) => {
  const number = 1 + (await c.tx.enteredGrade.count({ where: { enrollmentId: student.e['a@1'], examId: null } }))
  await insertEntry(c.tx, { enrollmentId: student.e['a@1'], offeringId: s.c.o['a@1'], examId: null, number, value, outOf: '20' }, { by: s.admin, now: c.now })
}
const setShare = (id: string, percentage: string) => (c: Change) => c.tx.exam.update({ where: { id }, data: { percentage } })
const setPoints = (examId: string, points: number, position = 1) => (c: Change) => c.tx.examQuestion.updateMany({ where: { examId, position }, data: { points } })
const nameOf = async ({ id }: Student) => (await db.user.findUniqueOrThrow({ where: { id } })).fullName
const isOpen = async (student: Student) => (await db.gradeRelease.count({ where: { enrollmentId: student.e['a@1'], endedAt: null } })) === 1
const grade = async (student: Student, now = NOW) => { const g = subjectGrade(await factOf(student.e['a@1'], now)); return [Number(g.value.n) / Number(g.value.d), g.final] }

/** Both final with 75, the third one is not released */
async function finals() {
  const s = await gradeSchool(3)
  const [a, b, c] = s.students
  for (const student of [a, b, c]) await fill(s, student, 'a@1', 10, 20, '15')
  await release(s, a.e['a@1'])
  await release(s, b.e['a@1'])
  return { s, a, b, c }
}

describe('the warnings', () => {
  it('do not come when no student sees a change', async () => {
    const { s, c } = await finals()
    // The activities of a grade that is not released are hidden (12.3)
    await saved(frame(s, setActivities(s, c, '3'))([]))
    expect(settleStudents).not.toHaveBeenCalled()
  })

  it('do not come for the first grade that a student sees: it replaces none (2.8)', async () => {
    const s = await gradeSchool()
    const [student] = s.students
    const { midterm } = s.exams['a@1']
    await sit(student.id, midterm, 10)
    await db.exam.update({ where: { id: midterm }, data: { percentage: '0' } }) // Shown, but no grade of the subject
    const inWinter = { ctx: asAdmin(s.admin, new Date('2026-12-01T09:00:00Z')) } // Before the final exam
    await saved(frame(s, setShare(midterm, '40'), inWinter)([]))
    await confirm('W49', frame(s, setShare(midterm, '30'), inWinter))
  })

  it('do not come for an exam with 0%, although the student sees its points: it is no part of the grade', async () => {
    const s = await gradeSchool()
    const [student] = s.students
    const { midterm, final } = s.exams['a@1']
    await fill(s, student, 'a@1', 10, 10, '15')
    await db.exam.update({ where: { id: final }, data: { percentage: '0' } })
    await saved(frame(s, setPoints(final, 30))([]))
    await confirm('W49', frame(s, setPoints(midterm, 30)))
  })

  it('W49: with the old and new grade of each student who sees it (1.3)', async () => {
    const { s, a, b } = await finals()
    const run = frame(s, async (c) => { await setActivities(s, b, '20')(c); await setActivities(s, a, '14.5')(c) })
    const first = await run([])
    expect(first).toMatchObject({ warnings: [{ student: null, warnings: [{ code: 'W49', params: { count: 2, students: [
      { name: await nameOf(a), old: '75', new: '74.5' }, { name: await nameOf(b), old: '75', new: '80' },
    ] } }] }] })
    await confirm('W49', run)
    expect([await grade(a), await grade(b)]).toEqual([[74.5, true], [80, true]])
    expect(settleStudents).not.toHaveBeenCalled() // Final and ناجح as before
  })

  it('W50 and W52: another result in the subject, while the year has a result already (7.8)', async () => {
    const { s, a, b } = await finals()
    await passed(a.id, a.membershipId)
    const run = frame(s, async (c) => { await setActivities(s, a, '0')(c); await setActivities(s, b, '16')(c) }, { refresh: [s.exams['a@1'].final] })
    await confirm('W49 W52', run)
    expect([await grade(a), vi.mocked(settleStudents).mock.calls.length]).toEqual([[60, true], 0])
    const again = frame(s, setShare(s.exams['a@1'].midterm, '39'))
    expect(await again([])).toMatchObject({ warnings: [
      { student: null, warnings: [{ code: 'W49' }, { code: 'W50', params: { count: 1 } }] },
      { student: { id: a.id, name: await nameOf(a) }, warnings: [{ code: 'W52', params: { label: 'PASSED' } }] },
    ] })
    await confirm('W49 W50 W52', again)
    expect(vi.mocked(settleStudents).mock.calls).toEqual([[[a.id], expect.any(Function)]])
    expect(await db.classMembership.findUnique({ where: { id: a.membershipId } })).toMatchObject({ result: 'PASSED' })
  })

  it('W51: a part without a grade ends the release (7.3)', async () => {
    const { s, a, b } = await finals()
    const { data, entries } = await entriesOf(() => confirm('W49 W51', frame(s, setActivities(s, a, null))))
    expect(data).toBeNull()
    expect([await isOpen(a), await isOpen(b), await grade(a)]).toEqual([false, true, [60, false]])
    const place = { studentId: a.id, enrollmentId: a.e['a@1'], offeringId: s.c.o['a@1'], classId: s.c.id }
    // One entry for this student, without the name or grade of anybody (15.2)
    expect(entries).toEqual([{ userId: s.admin, action: 'subject_grade_release_ended', details: {
      ...place, old: '75', new: 'علامة جزئية: 60 من 80 حتى الآن',
      warnings: [{ code: 'W49', params: { count: 1 } }, { code: 'W51', params: { count: 1 } }],
    } }])
    expect(settleStudents).toHaveBeenCalledOnce()
  })

  it('come again when the grades are others than the confirmed ones (AS 1.5)', async () => {
    const { s, a } = await finals()
    const run = frame(s, setShare(s.exams['a@1'].midterm, '30'))
    const seen = fingerprints(await run([]))
    await saved(frame(s, setActivities(s, a, '19'))(fingerprints(await frame(s, setActivities(s, a, '19'))([]))))
    expect(codes(await unchanged(() => run(seen)))).toBe('W49')
  })

  it('are only for admin: they have names and grades of others', async () => {
    const { s, a } = await finals()
    await unchanged(() => expect(frame(s, setActivities(s, a, '1'), { ctx: asTeacher(s.teacher) })([])).rejects.toThrow('Only a change of admin'))
  })
})

describe('the audit entries', () => {
  it('one for each final grade that changed, only when the action asks for it (15.1)', async () => {
    const { s, a, b } = await finals()
    const run = (recalculated: boolean, share: string) => entriesOf(() => confirm('W49', frame(s, setShare(s.exams['a@1'].midterm, share), { recalculated })))
    expect((await run(false, '41')).entries).toEqual([])
    const { entries } = await run(true, '30')
    expect(entries).toHaveLength(2)
    // The third student sees the exam only
    const details = { old: '75.5 من 101', new: '70 من 90', warnings: [{ code: 'W49', params: { count: 3 } }] }
    for (const { id: studentId } of [a, b]) {
      expect(entries).toContainEqual(expect.objectContaining({
        action: 'subject_grade_recalculated', details: expect.objectContaining({ studentId, ...details }),
      }))
    }
    const text = JSON.stringify(entries)
    for (const secret of [await nameOf(a), await nameOf(b), '0599000000', 'world-', 'سؤال', 'correct']) expect(text).not.toContain(secret)
  })

  it('an entry that cannot be saved saves nothing of the change (15.5)', async () => {
    const { s } = await finals()
    const change = setShare(s.exams['a@1'].midterm, '30')
    const confirmed = fingerprints(await frame(s, change)([]))
    await failsWithItsAuditEntry(asAdmin(s.admin), (ctx) => frame(s, change, { ctx, recalculated: true })(confirmed))
    expect(settleStudents).not.toHaveBeenCalled()
  })
})

describe('the points of a final grade (3.7)', () => {
  it('change only for the exam of this change', async () => {
    const { s, a } = await finals()
    const { midterm, final } = s.exams['a@1']
    // Both exams have other points now, but this change is about one of them
    await db.examQuestion.updateMany({ where: { examId: midterm, position: 1 }, data: { points: 30 } })
    await saved(frame(s, setPoints(final, 90, 2), { refresh: [final], recalculated: true })([])) // All points as before: 100%
    expect(await parts(a.e['a@1'])).toBe('RESULT 10/20, RESULT 100/100, ACTIVITIES 15/20')
    await confirm('W49', frame(s, async () => {}, { refresh: [midterm], recalculated: true }))
    expect(await parts(a.e['a@1'])).toBe('RESULT 30/40, RESULT 100/100, ACTIVITIES 15/20')
  })

  it('stay behind an own makeup exam (3.3), and a new attempt waits for admin, also after a correction (7.5)', async () => {
    const { s, a } = await finals()
    const { midterm } = s.exams['a@1']
    await db.exam.update({ where: { id: midterm }, data: { releasedAt: new Date('2026-11-12T09:00:00Z') } })
    const at = new Date('2027-06-21T09:00:00Z')
    const makeup = await newMakeup(s, a.id, midterm, at.toISOString(), '2027-06-21T12:00:00Z')
    await sit(a.id, midterm, 20, { id: makeup, at })
    const correct = (points: number, now: Date, recalculated = true) => frame(s, setPoints(midterm, points), { refresh: [midterm], recalculated, ctx: asAdmin(s.admin, now) })
    const during = new Date('2027-06-21T11:00:00Z')
    const after = new Date('2027-06-22T09:00:00Z')
    // The other student had the first question right: 30 of 40
    await confirm('W49', correct(30, during))
    expect(await parts(a.e['a@1'], during)).toContain('RESULT 10/20')
    await confirm('W49', correct(10, after))
    expect(await parts(a.e['a@1'], after)).toContain('RESULT 10/20')
    // A decision about this result takes it
    await confirm('W49', correct(10, after, false))
    expect(await parts(a.e['a@1'], after)).toContain('RESULT 20/20')
  })

  it('of an exam that comes back from 0% are the present ones, not those of an earlier release', async () => {
    const s = await gradeSchool(1)
    const [a] = s.students
    const { midterm } = s.exams['a@1']
    await fill(s, a, 'a@1', 10, 20, '15')
    await release(s, a.e['a@1'])
    await db.gradeRelease.updateMany({ where: { enrollmentId: a.e['a@1'] }, data: { endedAt: NOW, endedById: s.admin } })
    await db.examQuestion.updateMany({ where: { examId: midterm, position: 1 }, data: { points: 30 } })
    await db.exam.update({ where: { id: midterm }, data: { percentage: 0 } })
    await release(s, a.e['a@1'])
    await confirm('W49 W50', frame(s, setShare(midterm, '40'), { recalculated: true })) // 55 من 60, then 85
    expect(await parts(a.e['a@1'])).toBe('RESULT 30/40, RESULT 20/20, ACTIVITIES 15/20')
    expect((await factOf(a.e['a@1'])).used.get(midterm)).toMatchObject({ number: 2 })
  })

  it('follow a correction in the old class after two transfers (8.1), but not over an own result that waits', async () => {
    const first = await gradeSchool(1)
    const [second, third] = [await gradeSchool(0, ['a@1'], first), await gradeSchool(0, ['a@1'], first)]
    const [student] = first.students
    await fill(first, student, 'a@1', 10, 20, '15')
    const last = await transfer(second, await transfer(first, student, second, '2027-01-12'), third, '2027-01-14')
    await release(first, last.e['a@1'])
    const { midterm } = first.exams['a@1']
    const correct = (points: number) => frame(first, setPoints(midterm, points), { refresh: [midterm], recalculated: true })
    const { entries } = await entriesOf(() => confirm('W49', correct(30)))
    expect(entries).toMatchObject([{ action: 'subject_grade_recalculated', details: { enrollmentId: last.e['a@1'], old: '75', new: '85' } }])
    expect(await parts(last.e['a@1'])).toBe('MOVED 30/40, MOVED 20/20, MOVED 15/20')

    const own = third.exams['a@1'].midterm
    await ownerDb.examAttempt.deleteMany({ where: { examId: own } })
    const attempt = await sit(student.id, own, 0)
    expect((await factOf(last.e['a@1'])).results.get(own)).toMatchObject({ attemptId: attempt })
    await confirm('W49', correct(10))
    expect(await parts(last.e['a@1'])).toBe('MOVED 10/20, MOVED 20/20, MOVED 15/20')
    // The old exam is gone: then the own result counts
    await confirm('W49 W50', frame(first, (c) => c.tx.exam.update({ where: { id: midterm }, data: { cancelledAt: NOW } }), { refresh: [midterm], recalculated: true }))
    expect(await parts(last.e['a@1'])).toBe('RESULT 0/20, MOVED 20/20, MOVED 15/20')
  })
})

it('two changes of one subject wait for each other', async () => {
  const { s, a } = await finals()
  await enter(s, a.e['a@1'], ACTIVITIES, '10')
  const order: string[] = []
  const slow = (name: string) => frame(s, async () => { order.push(`${name} starts`); await new Promise((r) => setTimeout(r, 100)); order.push(`${name} ends`) })([])
  await Promise.all([slow('x'), slow('y')])
  expect(order.map((x) => x.split(' ')[1])).toEqual(['starts', 'ends', 'starts', 'ends'])
})
