import { expect, it } from 'vitest'
import { db } from '@/lib/db'
import { classAccess, offeringAccess, subjectsByClass, taughtOffering, teachesStudent, waitingStudents } from '@/lib/academics/access'
import { addStudents, transferStudent } from '@/lib/academics/main-membership'
import { endMembership, markAddedByMistake, recordYearResult } from '@/lib/academics/corrections'
import { loadStudents } from '@/lib/academics/state'
import { at, codes, confirm, klass, main, user, uuid, year } from './world'

it('answers the table of 21.7, the teacher checks, the books of a class and the waiting list', async () => {
  const admin = await user('ADMIN'), teacher = await user('TEACHER'), s = await user('STUDENT')
  const y = await year(2030)
  const a = await klass(y, 1, ['فقه@1', 'تفسير@2']), b = await klass(y, 1, ['فقه@1', 'نحو@2'], { 'فقه@1': a.o['فقه@1'] })
  const fiqh = a.o['فقه@1']
  const ok = async (r: Parameters<typeof codes>[0] | Promise<Parameters<typeof codes>[0]>) => expect(codes(await r)).toBe('saved')
  expect(await classAccess(db, s, a.id)).toEqual({ status: 'NONE' })
  expect(await classAccess(db, s, uuid())).toEqual({ status: 'NONE' })
  await ok(addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: [fiqh], confirmed: [] }))
  expect([await classAccess(db, s, a.id), await offeringAccess(db, s, fiqh), await offeringAccess(db, s, a.o['تفسير@2'])].map((x) => x.status)).toEqual(['CURRENT', 'CURRENT', 'NONE'])

  expect(await teachesStudent(db, teacher, s)).toBe(false)
  const as = await db.teacherAssignment.create({ data: { offeringId: fiqh, teacherId: teacher, startedById: admin, startedOn: new Date('2030-09-01') } })
  expect([await teachesStudent(db, teacher, s), (await taughtOffering(db, teacher, fiqh))?.id === fiqh]).toEqual([true, true])
  expect([await taughtOffering(db, teacher, b.o['نحو@2']), await taughtOffering(db, teacher, uuid())]).toEqual([null, null])
  await db.teacherAssignment.update({ where: { id: as.id }, data: { endedOn: new Date('2030-09-05'), endedById: admin } })
  expect([await teachesStudent(db, teacher, s), await taughtOffering(db, teacher, fiqh)]).toEqual([false, null])

  // Transfer to b, then b was a mistake: the time in a still counts
  await ok(transferStudent(at(admin, '2030-10-01'), { membershipId: (await main(s, a.id)).id, classId: b.id, offeringIds: [], confirmed: [] }))
  expect([await classAccess(db, s, a.id), await offeringAccess(db, s, fiqh)]).toEqual([{ status: 'LEFT', endedOn: '2030-10-01' }, { status: 'CURRENT' }])
  await ok(markAddedByMistake(at(admin, '2030-10-02'), { membershipId: (await main(s, b.id)).id, confirmed: [] }))
  expect([await classAccess(db, s, b.id), await offeringAccess(db, s, fiqh)]).toEqual([{ status: 'NONE' }, { status: 'LEFT', endedOn: '2030-10-01' }])
  const st = (await loadStudents(db, [s])).get(s)!
  const moves = await db.enrollmentMove.findMany({ where: { enrollment: { studentId: s } } })
  expect(subjectsByClass(st, moves).map((x) => [x.classId === a.id, x.enrolled]).sort()).toEqual([[true, false], [true, true]])

  // Waiting list, with a result on a class that was left (W14)
  const w = await user('STUDENT', 'ب'), left = await user('STUDENT', 'أ')
  await ok(addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [w, left], offeringIds: a.all, confirmed: [] }))
  await ok(endMembership(at(admin, '2030-12-01'), { membershipId: (await main(left, a.id)).id, kind: 'LEFT', reason: 'x', endedOn: '2030-12-01' }))
  await confirm('W13 W14', async (confirmed) => recordYearResult(at(admin, '2030-12-02'), { membershipId: (await main(left, a.id)).id, result: 'STAYED', confirmed }))
  await confirm('W13', async (confirmed) => recordYearResult(at(admin, '2031-05-02'), { membershipId: (await main(w, a.id)).id, result: 'PASSED', confirmed }))
  expect([await classAccess(db, w, a.id), await classAccess(db, left, a.id)]).toEqual([{ status: 'FINISHED' }, { status: 'LEFT', endedOn: '2030-12-01' }])
  expect((await waitingStudents(db, 1, false)).map((r) => [r.studentId, r.total])).toEqual([[left, 2], [w, 2]])
  await db.user.update({ where: { id: w }, data: { deactivatedAt: new Date() } })
  expect([(await waitingStudents(db, 1, false)).length, (await waitingStudents(db, 1, true)).length]).toEqual([1, 2])

  // 4.10: a class moves to another academic year with its offerings; the foreign key of class_subjects still holds
  const y2 = await year(2031), c = await klass(y, 2, ['نحو@1'])
  await db.$transaction([
    db.class.update({ where: { id: c.id }, data: { academicYearId: y2 } }),
    db.offering.updateMany({ where: { id: { in: c.all } }, data: { academicYearId: y2 } }),
  ])
  expect(await db.classSubject.count({ where: { classId: c.id, offering: { academicYearId: y2 } } })).toBe(1)
})
