import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Outcome } from '@/lib/academics'
import { db } from '@/lib/db'
import { waitingResults } from '@/lib/db/queries/grade-lists'
import { gradesInClass } from '@/lib/db/queries/student-grades'
import { changeMakeup, createExam, giveMakeups, setPoints, unpublishExam, withdrawMakeup } from '@/lib/exams'
import { ACTIVITIES, hundredths, subjectGrade } from '@/lib/grades'
import { saveActivities } from '@/lib/grades/activities'
import { decideResult, fillWithZero } from '@/lib/grades/operations'
import { resultKey } from '@/lib/grades/staff-view'
import { totalText } from '@/lib/grades/student-view'
import { codes, confirm, entriesOf, insist, saved, unchanged } from '../academics/world'
import { waitingForLocks } from '../setup/locks'
import {
  asAdmin, asTeacher, enter, factOf, fill, gradeSchool, gradeStudent, newMakeup, NOW, parts, release, sit, transfer,
  type School, type Student,
} from './world'

// The independent review of tasks 14, 15, 17 and 18

const A = 'a@1'
const RELEASED = new Date('2026-11-12T09:00:00Z')
const DAY = { startsAt: new Date('2027-06-21T09:00:00Z'), endsAt: new Date('2027-06-21T12:00:00Z') }
const AFTER = new Date('2027-06-22T09:00:00Z')
/** What the student sees of the subject */
const sees = async (s: School, student: Student, now = NOW) => {
  const [{ view }] = await gradesInClass(db, student.id, s.c.id, now)
  return view && 'grade' in view ? [view.state, view.grade] : view
}
const nameOf = async ({ id }: Student) => (await db.user.findUniqueOrThrow({ where: { id } })).fullName
const grade = async (id: string, now = NOW) => { const g = subjectGrade(await factOf(id, now)); return [totalText(g, 60), g.final] }
const waiting = async (id: string, now = AFTER) => (await waitingResults(db, now)).filter((x) => x.enrollment.id === id)
  .map(({ result }) => `${hundredths(result.points)}/${hundredths(result.total)}`)
/** The results of the midterm are out, also while somebody has a makeup exam */
const stayReleased = (examId: string) => db.exam.update({ where: { id: examId }, data: { releasedAt: RELEASED } })
async function sitMakeup(s: School, student: Student, examId: string, points: 0 | 10 | 20) {
  await stayReleased(examId)
  const id = await newMakeup(s, student.id, examId, DAY.startsAt.toISOString(), DAY.endsAt.toISOString())
  await sit(student.id, examId, points, { id, at: DAY.startsAt })
  return id
}
type Run = (confirmed: string[]) => Promise<Outcome<unknown>>
const W49 = async (run: Run) => {
  const answer = await run([])
  const all = !answer.success && 'warnings' in answer ? answer.warnings.flatMap(({ warnings }) => warnings) : []
  return all.flatMap((warning) => (warning.code === 'W49' ? warning.params.students : []))
}

describe('a makeup exam after the results are out (1.2, 1.3, 3.3, 3.7)', () => {
  /** One partial grade, and one final grade of the same exam */
  async function two() {
    const s = await gradeSchool(2)
    const [a, b] = s.students
    for (const student of [a, b]) await fill(s, student, A, 10, 20, '15')
    await release(s, b.e[A])
    return { s, a, b, ...s.exams[A] }
  }

  it('giving it hides a grade that the student sees, so admin gets W49. A final grade stays', async () => {
    const { s, a, b, midterm } = await two()
    const give: Run = (confirmed) => giveMakeups(asAdmin(s.admin), { examId: midterm, studentIds: [a.id, b.id], ...DAY, confirmed })
    expect(await W49(give)).toEqual([{ name: await nameOf(a), old: 'علامة جزئية: 75 من 100 حتى الآن', new: 'علامة جزئية: 55 من 60 حتى الآن' }])
    const { entries } = await entriesOf(() => confirm('W30 W32 W33 W33 W49', give))
    // One entry for each student, with the general warnings and the own one
    expect(entries).toHaveLength(2)
    for (const { id } of [a, b]) {
      expect(entries).toContainEqual(expect.objectContaining({ action: 'makeup_granted', details: expect.objectContaining({
        studentId: id, warnings: [{ code: 'W30', params: {} }, { code: 'W32', params: { date: '2027-02-01' } }, { code: 'W49', params: { count: 1 } }, { code: 'W33', params: {} }],
      }) }))
    }
    expect(await sees(s, a)).toEqual(['PARTIAL', 'علامة جزئية: 40 من 40 حتى الآن'])
    expect([await sees(s, b), await waiting(b.e[A], NOW)]).toEqual([['FINAL', '75'], []])
  })

  it('giving it to one student decides nothing about the waiting result of another one', async () => {
    const { s, a, b, midterm } = await two()
    // A correction while an own makeup exam hid the result of this student: the same attempt has other points now
    await db.examQuestion.updateMany({ where: { examId: midterm, position: 1 }, data: { points: 30 } })
    const state = async () => [await sees(s, b), await waiting(b.e[A], NOW)]
    const before = await state()
    expect(before).toEqual([['FINAL', '75'], ['30/40']])
    const { entries } = await entriesOf(() => saved(insist((confirmed) =>
      giveMakeups(asAdmin(s.admin), { examId: midterm, studentIds: [a.id], ...DAY, confirmed }))))
    expect(entries).toHaveLength(1)
    expect(await state()).toEqual(before)
  })

  it('new dates and withdrawing it: the same. The final grade goes on, and the other result waits for admin', async () => {
    const { s, a, b, midterm } = await two()
    const [forA, forB] = [await sitMakeup(s, a, midterm, 20), await sitMakeup(s, b, midterm, 20)]
    const admin = asAdmin(s.admin, AFTER)
    const later = { startsAt: DAY.startsAt, endsAt: new Date('2027-06-23T12:00:00Z') }
    expect(await sees(s, a, AFTER)).toEqual(['PARTIAL', 'علامة جزئية: 80 من 80 حتى الآن'])
    await confirm('W29 W30 W32 W49', (confirmed) => changeMakeup(admin, { makeupId: forA, seen: DAY, ...later, confirmed }))
    expect(await sees(s, a, AFTER)).toEqual(['PARTIAL', 'علامة جزئية: 40 من 40 حتى الآن'])
    await confirm('W36 W49', (confirmed) => withdrawMakeup(admin, { makeupId: forA, confirmed }))
    expect(await sees(s, a, AFTER)).toEqual(['PARTIAL', 'علامة جزئية: 60 من 80 حتى الآن'])

    const { result } = (await waitingResults(db, AFTER)).find((x) => x.enrollment.id === b.e[A])!
    await saved(insist((confirmed) => decideResult(admin, { enrollmentId: b.e[A], examId: midterm, use: true, result: resultKey(result), confirmed })))
    expect(await sees(s, b, AFTER)).toEqual(['FINAL', '95'])
    await confirm('W36', (confirmed) => withdrawMakeup(admin, { makeupId: forB, confirmed }))
    expect([await sees(s, b, AFTER), await waiting(b.e[A])]).toEqual([['FINAL', '95'], ['10/20']])
  })

  it('withdrawn, and the student has no other result: the final grade has a part without a grade, so it ends after W51 (7.3)', async () => {
    const s = await gradeSchool(0)
    const late = await gradeStudent(s, [A], '2026-12-01') // After the midterm
    const { midterm, final } = s.exams[A]
    const makeupId = await sitMakeup(s, late, midterm, 20)
    await sit(late.id, final, 20)
    await enter(s, late.e[A], ACTIVITIES, '20')
    await release(s, late.e[A], AFTER)
    expect(await grade(late.e[A], AFTER)).toEqual(['100', true])
    const { entries } = await entriesOf(() => confirm('W36 W49 W51', (confirmed) => withdrawMakeup(asAdmin(s.admin, AFTER), { makeupId, confirmed })))
    const actions = new Map((entries as { action: string; details: object }[]).map(({ action, details }) => [action, details]))
    expect([...actions.keys()].sort()).toEqual(['makeup_withdrawn', 'subject_grade_release_ended'])
    expect(actions.get('subject_grade_release_ended')).toMatchObject({ enrollmentId: late.e[A], old: '100' })
    expect(await parts(late.e[A], AFTER)).toBe('NO GRADE, RESULT 20/20, ACTIVITIES 20/20')
  })
})

describe('a makeup exam in the old class of a transfer (8.1)', () => {
  async function moved(isFinalBefore: boolean) {
    const first = await gradeSchool(1)
    const second = await gradeSchool(0, [A], first)
    const [student] = first.students
    await fill(first, student, A, 10, 20, '15')
    if (isFinalBefore) await release(first, student.e[A])
    const next = await transfer(first, student, second, '2027-01-08') // Before the final of the new class ended
    return { first, second, old: student, next, id: next.e[A] }
  }

  it('hides the moved grade. A correction meanwhile must not take it out of the final grade (3.3)', async () => {
    const { first, second, next, id } = await moved(false)
    await release(second, id)
    expect(await parts(id)).toBe('MOVED 10/20, MOVED 20/20, MOVED 15/20')
    const { final } = first.exams[A]
    await stayReleased(final)
    await newMakeup(first, next.id, final, DAY.startsAt.toISOString(), DAY.endsAt.toISOString())
    const row = await db.examQuestion.findFirstOrThrow({ where: { examId: final, position: 1 } })
    const change: Run = (confirmed) => setPoints(asAdmin(first.admin), { examId: final, seen: { [row.id]: '10' }, points: '30', confirmed })
    await saved(insist(change))
    expect([await parts(id), await grade(id)]).toEqual(['MOVED 10/20, MOVED 20/20, MOVED 15/20', ['75', true]])
    // And nobody is asked about a 0 that is only there until the makeup exam ends
    expect(await waiting(id, NOW)).toEqual([])
  })

  it('gives no 0 in the new class while the grade can still come (3.3)', async () => {
    const first = await gradeSchool(2)
    const second = await gradeSchool(0, [A], first)
    const { midterm, final } = first.exams[A]
    const ids: string[] = []
    for (const [i, student] of first.students.entries()) {
      await sit(student.id, midterm, 10)
      if (i === 0) await sit(student.id, final, 20)
      await newMakeup(first, student.id, final, DAY.startsAt.toISOString(), DAY.endsAt.toISOString())
      ids.push((await transfer(first, student, second, '2027-01-08')).e[A])
    }
    // The old final waits for both makeup exams. The new one is over, and its results are out
    for (const id of ids) expect(await parts(id)).toBe('MOVED 10/20, NO GRADE, NO GRADE')
    expect(await parts(ids[0], AFTER)).toBe('MOVED 10/20, MOVED 20/20, NO GRADE')
    expect(await parts(ids[1], AFTER)).toBe('MOVED 10/20, ZERO 0/20, NO GRADE')
  })

  it('waits for admin when the grade of the old class was final before the transfer (3.7, 7.5)', async () => {
    const { first, second, old, id } = await moved(true)
    await release(second, id)
    await sitMakeup(first, old, first.exams[A].midterm, 20)
    expect([await parts(id, AFTER), await waiting(id), await waiting(old.e[A])]).toEqual(['MOVED 10/20, MOVED 20/20, MOVED 15/20', [], ['20/20']])

    const { result } = (await waitingResults(db, AFTER)).find((x) => x.enrollment.id === old.e[A])!
    const input = { enrollmentId: old.e[A], examId: first.exams[A].midterm, use: true, result: resultKey(result) }
    const use: Run = (confirmed) => decideResult(asAdmin(first.admin, AFTER), { ...input, confirmed })
    await confirm('W49', use)
    expect([await parts(id, AFTER), await grade(id, AFTER), await waiting(id), await waiting(old.e[A])]).toEqual(
      ['MOVED 20/20, MOVED 20/20, MOVED 15/20', ['95', true], [], []]
    )
    expect(await unchanged(() => use([]))).toEqual({ success: true, data: null }) // Sent twice
  })
})

describe('fillWithZero', () => {
  it('needs W49 for a student who sees the 0 at once, because the results are out (7.2, 1.3)', async () => {
    const s = await gradeSchool(0)
    const [late, other] = [await gradeStudent(s, [A], '2026-12-01'), await gradeStudent(s, [A], '2026-12-01')]
    const { midterm, final } = s.exams[A]
    await sit(late.id, final, 20)
    await enter(s, late.e[A], ACTIVITIES, '20')
    // This one misses only the activities, and does not see that 0 before the release
    await enter(s, other.e[A], midterm, '30')
    await sit(other.id, final, 20)
    expect(await sees(s, late)).toEqual(['PARTIAL', 'علامة جزئية: 40 من 40 حتى الآن'])
    const missing = { [late.e[A]]: [midterm], [other.e[A]]: [ACTIVITIES] }
    const zero: Run = (confirmed) => fillWithZero(asAdmin(s.admin), { offeringId: s.c.o[A], missing, confirmed })
    expect(await W49(zero)).toEqual([{ name: await nameOf(late), old: 'علامة جزئية: 60 من 60 حتى الآن', new: 'علامة جزئية: 60 من 100 حتى الآن' }])
    const { data, entries } = await entriesOf(() => confirm('W49', zero))
    expect(data).toEqual({ students: 2 })
    expect(entries).toHaveLength(2)
    expect(entries).toContainEqual(expect.objectContaining({ action: 'admin_grade_saved', details: expect.objectContaining({
      studentId: late.id, part: midterm, missing: true, warnings: [{ code: 'W49', params: { count: 1 } }],
    }) }))
    expect(await sees(s, late)).toEqual(['PARTIAL', 'علامة جزئية: 40 من 80 حتى الآن'])
  })
})

describe('a teacher whose assignment ends while the request waits for the lock (14.4)', () => {
  it('saves nothing', async () => {
    const s = await gradeSchool(1)
    const offeringId = s.c.o[A]
    const { midterm } = s.exams[A]
    const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: offeringId } })
    const id = s.students[0].e[A]
    const examId = randomUUID()
    const requests: (() => Promise<Outcome<unknown>>)[] = [
      () => saveActivities(asTeacher(s.teacher), { offeringId, percentage: '20', grades: [{ id, value: '5', seen: [null] }] }),
      () => createExam(asTeacher(s.teacher), { id: examId, offeringId, name: 'تجربة', type: 'DEMO', percentage: null, confirmed: [] }),
      () => unpublishExam(asTeacher(s.teacher), { examId: midterm, confirmed: [] }),
    ]
    for (const request of requests) {
      const { id: assignment } = await db.teacherAssignment.findFirstOrThrow({ where: { teacherId: s.teacher } })
      let answer: Promise<Outcome<unknown>> | undefined
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM subjects WHERE id = ${subjectId}::uuid FOR NO KEY UPDATE`
        answer = request()
        await waitingForLocks(1)
        await db.teacherAssignment.update({ where: { id: assignment }, data: { endedOn: new Date('2027-06-20'), endedById: s.admin } })
      })
      expect(codes(await answer!)).toBe('auth.actionForbidden')
      await db.teacherAssignment.update({ where: { id: assignment }, data: { endedOn: null, endedById: null } })
    }
    expect([await db.enteredGrade.count({ where: { enrollmentId: id } }), await db.exam.count({ where: { id: examId } })]).toEqual([0, 0])
    expect((await db.exam.findUniqueOrThrow({ where: { id: midterm } })).publishedAt).not.toBeNull()
  })
})
