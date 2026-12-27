import { beforeAll, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { addStudents } from '@/lib/academics/main-membership'
import { endMembership } from '@/lib/academics/corrections'
import { closeLectures, updateLectures } from '@/lib/lectures/lectures'
import { at, codes, confirm, klass, main, user, uuid, year } from './world'
import { lecture, mark, save, teach } from './lecture-world'

let admin: string, t1: string, t2: string, y: string
beforeAll(async () => { admin = await user('ADMIN'); t1 = await user('TEACHER'); t2 = await user('TEACHER'); y = await year(2030) })
async function room(n: number, slot = '2030-10-05 10:00-11:00') {
  const c = await klass(y, 1, [`s${uuid()}@1`]), s = await Promise.all(Array.from({ length: n }, () => user('STUDENT')))
  await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: c.id, studentIds: s, offeringIds: c.all, confirmed }))
  await teach(c.all[0], t1, admin); await teach(c.all[0], t2, admin)
  return { c, s, l: await lecture(c.all[0], slot) }
}
const now = async (lectureId: string) => Object.fromEntries((await db.attendance.findMany({ where: { lectureId } })).map((a) => [a.studentId, a.status]))
const entries = (lectureId: string) => db.auditLog.count({ where: { action: { startsWith: 'attendance_' }, details: { path: ['lectureId'], equals: lectureId } } })

it('Requirement 6: times by the moment of arrival, and the permission first', async () => {
  const { s: [s], l, c } = await room(1)
  const stranger = await user('TEACHER')
  const P = [mark(s, 'PRESENT')]
  const at2 = (when: string, by = t1, role: 'ADMIN' | 'TEACHER' = 'TEACHER') => save(l, by, role, P, { when }).then(codes)
  expect(await at2('2030-10-05T06:59:59Z')).toBe('lectures.notStarted') // 09:59:59 in Hebron
  expect(await at2('2030-10-05T06:59:59Z', admin, 'ADMIN')).toBe('lectures.notStarted')
  expect(await at2('2030-10-05T06:59:59Z', stranger)).toBe('auth.actionForbidden')
  expect(await at2('2030-10-05T21:00:00Z')).toBe('lectures.dayEnded') // 00:00 of the next day
  expect(await at2('2030-10-05T21:00:00Z', stranger)).toBe('auth.actionForbidden')
  expect(await now(l.id)).toEqual({})
  expect(await at2('2030-10-05T20:59:59.999Z')).toBe('saved')
  expect(await at2('2032-10-05T21:00:00Z', admin, 'ADMIN')).toBe('saved')
  // Wrong ID, and a lecture marked as a mistake: the same answer for a teacher (11.5)
  expect(codes(await save({ ...l, id: uuid() }, t1, 'TEACHER', P))).toBe('auth.actionForbidden')
  await confirm('W25', (confirmed) => closeLectures(at(admin, '2030-10-05'), { lectures: [l], status: 'MISTAKE', confirmed }))
  expect(codes(await save(l, t1, 'TEACHER', P))).toBe('auth.actionForbidden')
  expect(codes(await save(l, admin, 'ADMIN', P))).toBe('academics.staleData')
  const l2 = await lecture(c.all[0], '2030-10-06 10:00-11:00')
  await db.teacherAssignment.updateMany({ where: { offeringId: c.all[0], teacherId: t1 }, data: { endedOn: new Date('2030-10-06'), endedById: admin } })
  expect(codes(await save(l2, t1, 'TEACHER', P))).toBe('auth.actionForbidden') // 11.6
})

it('Requirement 7: conflicts, a repeated save, others, history', async () => {
  const { s, l, c } = await room(4), [a, b, d, e] = s
  const first = await save(l, t1, 'TEACHER', [mark(a, 'PRESENT'), mark(b, 'ABSENT')])
  expect(first).toEqual({ success: true, data: { saved: true, notInList: 0, values: { [a]: 'PRESENT', [b]: 'ABSENT', [d]: null, [e]: null } } })
  expect(await save(l, t1, 'TEACHER', [mark(a, 'PRESENT', null, 'PRESENT'), mark(b, 'ABSENT', null, 'ABSENT')])).toEqual(first) // 7.11
  expect(await entries(l.id)).toBe(2)
  // After the lost answer the teacher changed a choice: no false message about another person
  expect(await save(l, t1, 'TEACHER', [mark(a, 'ABSENT', null, 'PRESENT')])).toMatchObject({ data: { saved: true } })
  // 7.14: another choice for the same student, nothing is saved, then it is
  expect(await save(l, t2, 'TEACHER', [mark(a, 'PRESENT'), mark(d, 'PRESENT')])).toEqual({ success: true, data: { saved: false, conflicts: [{ id: a, value: 'ABSENT' }] } })
  expect((await now(l.id))[d]).toBeUndefined()
  expect(await save(l, t2, 'TEACHER', [mark(a, 'PRESENT', 'ABSENT'), mark(d, 'PRESENT')])).toMatchObject({ data: { saved: true } })
  // 7.15, and 6.9
  const other = await room(1)
  expect(await save(l, t1, 'TEACHER', [mark(other.s[0], 'PRESENT'), mark(uuid(), 'ABSENT'), mark(d, null, 'PRESENT')])).toMatchObject({ data: { saved: true, notInList: 2, values: { [d]: null } } })
  const values = await db.attendanceValue.findMany({ where: { lectureId: l.id, studentId: a }, orderBy: { savedAt: 'asc' } })
  expect(values.map((v) => [v.status, v.savedById])).toEqual(expect.arrayContaining([['PRESENT', t1], ['ABSENT', t1], ['PRESENT', t2]]))
  expect((await db.auditLog.findMany({ where: { details: { path: ['studentId'], equals: d } } })).map((x) => x.action).filter((x) => x.startsWith('att')).sort()).toEqual(['attendance_cleared', 'attendance_recorded'])
  // 5.10 and W26: only admin, per student
  await confirm('saved', async () => endMembership(at(admin, '2030-10-04'), { membershipId: (await main(e, c.id)).id, kind: 'LEFT', reason: 'x', endedOn: '2030-10-04' }))
  expect(await save(l, t1, 'TEACHER', [mark(e, 'PRESENT')])).toMatchObject({ data: { notInList: 1 } })
  const w = await save(l, admin, 'ADMIN', [mark(e, 'PRESENT')])
  expect(codes(w)).toBe('W26')
  await confirm('W26', (confirmed) => save(l, admin, 'ADMIN', [mark(e, 'PRESENT')], { confirmed }))
  expect(await save(l, t1, 'TEACHER', [mark(e, 'ABSENT', 'PRESENT')])).toMatchObject({ data: { notInList: 0, values: { [e]: 'ABSENT' } } }) // Now on the list
  // 12.5
  await db.$executeRawUnsafe(`ALTER TABLE audit_logs ADD CONSTRAINT boom CHECK (action <> 'attendance_changed') NOT VALID`)
  await expect(save(l, t1, 'TEACHER', [mark(e, 'PRESENT', 'ABSENT')])).rejects.toThrow()
  await db.$executeRawUnsafe(`ALTER TABLE audit_logs DROP CONSTRAINT boom`)
  expect((await now(l.id))[e]).toBe('ABSENT')
})

it('7.13: two people save different students, 30 rounds', async () => {
  for (let i = 0; i < 30; i++) {
    const { s, l } = await room(6)
    const [x, z] = await Promise.all([
      save(l, t1, 'TEACHER', s.slice(0, 4).map((id) => mark(id, 'PRESENT'))),
      save(l, t2, 'TEACHER', s.slice(3).map((id) => mark(id, id === s[3] ? 'PRESENT' : 'ABSENT'))),
    ])
    expect([x, z]).toMatchObject([{ data: { saved: true } }, { data: { saved: true } }])
    expect(Object.values(await now(l.id)).sort()).toEqual(['ABSENT', 'ABSENT', 'PRESENT', 'PRESENT', 'PRESENT', 'PRESENT'])
    expect(await entries(l.id)).toBe(6) // The student in both requests has one entry
  }
}, 60000)

it('7.14 at the same time: one wins, the other one is asked', async () => {
  for (let i = 0; i < 30; i++) {
    const { s, l } = await room(3)
    const r = await Promise.all([
      save(l, t1, 'TEACHER', s.map((id) => mark(id, 'PRESENT'))), save(l, t2, 'TEACHER', s.map((id) => mark(id, 'ABSENT')))])
    expect(r.map((x) => x.success && x.data.saved).sort()).toEqual([false, true])
    expect(new Set(Object.values(await now(l.id))).size).toBe(1)
  }
}, 60000)

it('saving against moving, cancelling and deactivation', async () => {
  const out: Record<string, number> = {}
  const count = (k: string) => { out[k] = (out[k] ?? 0) + 1 }
  for (let i = 0; i < 40; i++) {
    const { s, l } = await room(5)
    const teacher = await user('TEACHER'); await teach(l.offeringId, teacher, admin)
    const change = i % 2 ? updateLectures(at(admin, '2030-10-05'), { lectures: [l], day: '2030-10-20', start: '10:00', end: '11:00', confirmed: [] })
      : closeLectures(at(admin, '2030-10-05'), { lectures: [l], status: 'CANCELLED', confirmed: [] })
    // The same locks as the deactivation of foundation-auth
    const deactivate = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM users WHERE role = 'ADMIN' ORDER BY id FOR UPDATE`
      const id = i % 3 ? s[0] : teacher
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${id}::uuid FOR UPDATE`
      await tx.user.update({ where: { id }, data: { deactivatedAt: new Date('2030-10-05T09:00:00Z') } })
    })
    const [a, b] = await Promise.all([save(l, teacher, 'TEACHER', s.map((id) => mark(id, 'PRESENT'))), change, deactivate])
    const recorded = await db.attendance.count({ where: { lectureId: l.id } })
    const row = await db.lecture.findUniqueOrThrow({ where: { id: l.id } })
    const changed = row.status !== 'SCHEDULED' || row.day.getUTCDate() === 20
    // Never both: the change would have needed W25, or was refused by 4.3
    expect(recorded > 0 && changed).toBe(false)
    count(`${codes(a)} / ${codes(b)}`)
  }
  const [{ deadlocks }] = await db.$queryRaw<{ deadlocks: number }[]>`SELECT deadlocks::int FROM pg_stat_database WHERE datname = current_database()`
  console.log(out, { deadlocks })
  expect(deadlocks).toBe(0)
}, 60000)
