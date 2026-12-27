import { expect, it } from 'vitest'
import { deactivateAccount, reactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { everything, user } from './academics/world'
import { fill, gradeSchool, release } from './grades/world'
import { lecture, record } from './lectures/world'

const SAVED = { success: true, data: null }

/** Every row of the site that is history of a person. The audit log only gets new entries */
async function history() {
  const { audit, ...rows } = await everything()
  return { rows, audit }
}

it('a deactivated student and teacher keep classes, attendance, exams, grades and assignments (5.5)', async () => {
  const s = await gradeSchool(1, ['a@1'])
  const [student] = s.students
  const assistant = await user('ADMIN')
  await fill(s, student, 'a@1', 20, 10, '15')
  await release(s, student.e['a@1'])
  const lesson = await lecture(s.c.o['a@1'], '2026-10-05 10:00-11:00', { created: '2026-09-01' })
  await record(lesson, student.id, { membershipId: student.membershipId, enrollmentId: student.e['a@1'] }, 'PRESENT', s.teacher)

  const before = await history()
  // The world really has something of each kind, so an empty list cannot make this pass
  for (const kind of ['memberships', 'enrollments', 'attendance', 'attendanceValues', 'attempts', 'examAnswers', 'enteredGrades',
    'gradeDecisions', 'gradeReleases', 'assignments'] as const) {
    expect([kind, before.rows[kind].length > 0]).toEqual([kind, true])
  }

  const admin = { id: assistant, ipAddress: null }
  for (const id of [student.id, s.teacher]) expect(await deactivateAccount(admin, id)).toEqual(SAVED)
  expect(await db.user.count({ where: { id: { in: [student.id, s.teacher] }, deactivatedAt: { not: null } } })).toBe(2)
  const after = await history()
  expect(after.rows).toEqual(before.rows)
  expect(after.audit).toHaveLength(before.audit.length + 2)
  expect(after.audit).toEqual(expect.arrayContaining(before.audit))

  for (const id of [student.id, s.teacher]) expect(await reactivateAccount(admin, id)).toEqual(SAVED)
  expect((await history()).rows).toEqual(before.rows)
})
