import { beforeAll, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { hebronNow } from '@/lib/academics/calendar'
import { addStudents, transferStudent } from '@/lib/academics/main-membership'
import type { Outcome } from '@/lib/academics/change'
import { closeLectures, createLectures, previewWeekly, restoreLecture, updateLectures } from '@/lib/lectures/lectures'
import { at, codes, confirm, klass, main, user, year } from './world'
import { lecture, mark, save, teach } from './lecture-world'

let admin: string, teacher: string, y: string
beforeAll(async () => { admin = await user('ADMIN'); teacher = await user('TEACHER', 'معلم'); y = await year(2030) })
const slot = (text: string) => { const [day, t] = text.split(' '), [start, end] = t.split('-'); return { day, start, end } }
const warnings = (r: Outcome<unknown>) => (!r.success && 'warnings' in r ? r.warnings.flatMap((g) => g.warnings) : [])
const create = (offeringId: string, slots: string[], confirmed: string[] = [], day = '2030-09-01') =>
  createLectures(at(admin, day), { offeringId, lectures: slots.map(slot), confirmed })
const status = async (id: string) => (await db.lecture.findUniqueOrThrow({ where: { id } })).status
const times = async (id: string) => { const l = await db.lecture.findUniqueOrThrow({ where: { id } }); return [l.day, l.startTime, l.endTime].map((d) => d.toISOString()).join(' ') }

it('Requirement 2: values, errors and W19 to W23', async () => {
  const a = await klass(y, 1, ['h@1', 'i@1']), b = await klass(y, 1, ['j@1'])
  const s = [await user('STUDENT'), await user('STUDENT')]
  await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: s, offeringIds: a.all, confirmed }))
  const o = a.o['h@1']
  const { ids } = await confirm('saved', () => create(o, ['2030-10-05 10:00-11:30']))
  expect(await times(ids[0])).toBe('2030-10-05T00:00:00.000Z 1970-01-01T10:00:00.000Z 1970-01-01T11:30:00.000Z')
  expect(codes(await create(o, ['2030-10-05 10:00-12:00']))).toBe('lectures.alreadyExists')
  expect(codes(await create(o, ['2030-10-06 10:00-10:00']))).toBe('lectures.endBeforeStart')
  expect(codes(await create(o, ['2030-10-06 10:00-11:00', '2030-10-06 10:00-12:00']))).toBe('lectures.alreadyExists')
  expect(codes(await create(o, ['2030-10-05 11:30-12:00']))).toBe('saved') // 1.3
  expect(warnings(await create(o, ['2031-01-16 10:00-11:00']))).toEqual([{ code: 'W19', params: { days: ['2031-01-16'] } }])
  expect(codes(await create(o, ['2030-10-07 12:00-13:00'], [], '2030-10-07'))).toBe('W20') // Exactly 12:00 in Hebron
  expect(codes(await create(o, ['2030-10-07 12:01-13:00'], [], '2030-10-07'))).toBe('saved')
  expect(warnings(await create(o, ['2030-10-05 11:00-11:45']))).toEqual([{ code: 'W21', params: { slots: [slot('2030-10-05 10:00-11:30'), slot('2030-10-05 11:30-12:00')] } }])
  // W22 and W23, only with an open assignment to both
  await teach(o, teacher, admin); await teach(b.o['j@1'], teacher, admin)
  expect(warnings(await create(b.o['j@1'], ['2030-10-05 09:00-10:01']))).toEqual([
    { code: 'W22', params: { teacher: expect.stringMatching('معلم'), subject: 'h', slots: [slot('2030-10-05 10:00-11:30')] } }])
  expect(warnings(await create(a.o['i@1'], ['2030-10-05 09:00-10:01', '2030-10-07 12:30-12:40']))).toEqual([
    { code: 'W23', params: { subject: 'h', count: 2, slots: [slot('2030-10-05 10:00-11:30'), slot('2030-10-07 12:01-13:00')] } }])
  expect(await db.auditLog.count({ where: { action: 'lecture_created' } })).toBe(3)
})

it('2.5: two equal requests at the same time', async () => {
  const a = await klass(y, 1, ['k@1'])
  for (let i = 10; i < 25; i++) {
    const r = await Promise.all([1, 2, 3].map(() => create(a.all[0], [`2030-10-${i} 10:00-11:00`])))
    expect(r.map(codes).sort()).toEqual(['lectures.alreadyExists', 'lectures.alreadyExists', 'saved'])
  }
  // Also for code without the lock
  const l = (await db.lecture.findFirstOrThrow({ where: { offeringId: a.all[0] } }))
  await expect(db.lecture.create({ data: { offeringId: l.offeringId, day: l.day, startTime: l.startTime, endTime: l.endTime, createdAt: new Date() } })).rejects.toThrow()
})

it('Requirement 3: preview', async () => {
  const a = await klass(y, 1, ['m@1'])
  await lecture(a.all[0], '2030-10-06 10:00-11:00')
  const input = { offeringId: a.all[0], times: [{ weekday: 0, start: '10:00', end: '11:00' }, { weekday: 2, start: '08:00', end: '09:00' }], from: '2030-10-01', to: '2030-10-13' }
  const p = await previewWeekly(db, input, hebronNow(new Date('2030-10-02T09:00:00Z')))
  expect(p).toEqual({
    create: [{ ...slot('2030-10-01 08:00-09:00'), codes: ['W20'] }, { ...slot('2030-10-08 08:00-09:00'), codes: [] }, { ...slot('2030-10-13 10:00-11:00'), codes: [] }],
    exists: [slot('2030-10-06 10:00-11:00')],
  })
  const now = hebronNow(new Date())
  expect(await previewWeekly(db, { ...input, to: '2030-09-01' }, now)).toEqual({ error: 'academics.endBeforeStart' })
  expect(await previewWeekly(db, { ...input, to: '9999-12-31' }, now)).toEqual({ error: 'lectures.tooMany' })
  expect(await previewWeekly(db, { ...input, times: [input.times[0]], to: '2030-10-06' }, now)).toEqual({ error: 'lectures.nothingNew' })
})

it('Requirement 4: change, cancel, mistake, restore', async () => {
  const a = await klass(y, 1, ['n@1', 'p@1']), s = await user('STUDENT'), o = a.o['n@1']
  await teach(o, teacher, admin)
  await confirm('saved', (confirmed) => addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: a.all, confirmed }))
  const l1 = await lecture(o, '2030-10-05 10:00-11:00'), l2 = await lecture(a.o['p@1'], '2030-10-06 10:00-11:00'), l3 = await lecture(o, '2030-10-05 08:00-09:00')
  await save(l1, teacher, 'TEACHER', [mark(s, 'PRESENT')])
  const move = (ls: (typeof l1)[], start: string, end: string, confirmed: string[] = [], day?: string) =>
    updateLectures(at(admin, '2030-10-07'), { lectures: ls, day, start, end, confirmed })
  // 4.3, 2.5 and 4.10: nothing is saved, and the reasons are named
  expect(await move([l1], '10:00', '11:00', [], '2030-10-08')).toMatchObject({ error: 'lectures.recordedNotStarted' })
  expect(await move([l1, l2, l3], '10:00', '12:00')).toMatchObject({ refused: [{ id: l1.id }, { id: l3.id }].sort((p, q) => p.id.localeCompare(q.id)), error: 'lectures.alreadyExists' })
  const r = await move([l1, l2], '12:00', '13:00')
  expect(warnings(r).map((w) => w.code)).toEqual(['W25', 'W20'])
  await confirm('W20 W25', (confirmed) => move([l1, l2], '12:00', '13:00', confirmed))
  expect(codes(await move([l1, l2], '12:00', '13:00'))).toBe('saved') // Sent twice
  expect(await db.auditLog.count({ where: { action: 'lecture_updated' } })).toBe(2)
  expect(codes(await move([l1], '14:00', '15:00'))).toBe('academics.staleData') // The page shows the old time
  const now = { ...l1, start: '12:00', end: '13:00' }
  expect(await db.attendance.count({ where: { lectureId: l1.id, status: 'PRESENT' } })).toBe(1)

  const close = (l: typeof l1, to: 'CANCELLED' | 'MISTAKE', confirmed: string[] = []) =>
    closeLectures(at(admin, '2030-10-07'), { lectures: [l], status: to, confirmed })
  await confirm('W25', (confirmed) => close(now, 'CANCELLED', confirmed))
  expect(codes(await close(now, 'CANCELLED'))).toBe('saved')
  expect(codes(await move([now], '15:00', '16:00'))).toBe('lectures.notScheduled')
  expect(codes(await save(now, admin, 'ADMIN', [mark(s, 'ABSENT', 'PRESENT')]))).toBe('academics.staleData') // 7.16
  // While it is cancelled, another one takes its place, and the undo is refused
  await confirm('W20', (confirmed) => createLectures(at(admin, '2030-10-07'), { offeringId: o, lectures: [slot('2030-10-05 12:00-12:30')], confirmed }))
  const back = (confirmed: string[] = []) => restoreLecture(at(admin, '2030-10-07'), { lecture: now, confirmed })
  expect(codes(await back())).toBe('lectures.alreadyExists')
  await confirm('W25', (confirmed) => close(now, 'MISTAKE', confirmed)) // From cancelled to mistake
  expect(codes(await close(now, 'CANCELLED'))).toBe('lectures.notScheduled')
  const other = await db.lecture.findFirstOrThrow({ where: { offeringId: o, status: 'SCHEDULED', startTime: new Date('1970-01-01T12:00:00Z') } })
  await confirm('saved', (confirmed) => close({ id: other.id as `${string}-${string}-${string}-${string}-${string}`, offeringId: o, ...slot('2030-10-05 12:00-12:30') }, 'MISTAKE', confirmed))
  expect(codes(await back())).toBe('saved')
  expect(await status(l1.id)).toBe('SCHEDULED')
  expect((await db.auditLog.groupBy({ by: ['action'], _count: true, where: { action: { startsWith: 'lecture_' } } })).map((x) => x.action).sort())
    .toEqual(['lecture_added_by_mistake', 'lecture_cancelled', 'lecture_created', 'lecture_restored', 'lecture_updated'])
  // 4.12
  for (const table of ['lectures', 'attendance', 'attendance_values']) {
    await expect(db.$executeRawUnsafe(`DELETE FROM ${table}`)).rejects.toThrow('History')
    await expect(db.$executeRawUnsafe(`TRUNCATE ${table} CASCADE`)).rejects.toThrow('History')
  }
  await expect(db.$executeRawUnsafe(`UPDATE attendance_values SET status = NULL`)).rejects.toThrow('History')
})

it('W24: adding, transfer, automatic', async () => {
  const a = await klass(y, 1, ['q@1', 'r@1']), b = await klass(y, 1, ['q@1', 't@1'], { 'q@1': a.o['q@1'] }), s = [await user('STUDENT'), await user('STUDENT')]
  await lecture(a.o['q@1'], '2030-11-05 10:00-11:00'); await lecture(a.o['q@1'], '2030-10-01 10:00-11:00')
  await lecture(a.o['r@1'], '2030-11-05 10:30-11:30'); await lecture(a.o['r@1'], '2030-10-01 10:00-11:00') // The second pair has ended
  for (const d of ['05', '06']) await lecture(b.o['t@1'], `2030-11-${d} 09:00-10:30`)
  await lecture(a.o['q@1'], '2030-11-06 10:00-11:00')
  const r = await addStudents(at(admin, '2030-10-15'), { classId: a.id, studentIds: s, offeringIds: a.all, confirmed: [] })
  expect(warnings(r)).toHaveLength(2)
  expect(warnings(r)[0].params).toMatchObject({ count: 1 })
  await confirm('W24 W24', (confirmed) => addStudents(at(admin, '2030-10-15'), { classId: a.id, studentIds: s, offeringIds: a.all, confirmed }))
  const t = await transferStudent(at(admin, '2030-10-16'), { membershipId: (await main(s[0], a.id)).id, classId: b.id, offeringIds: b.all, confirmed: [] })
  expect(warnings(t).map((w) => [w.code, w.params])).toEqual([['W24', { subject: 't', other: 'q', count: 2 }]])
  // 1.7
  const c = await klass(y, 1, ['u@1', 'v@1']), z = await user('STUDENT')
  await lecture(c.o['u@1'], '2030-11-05 10:00-11:00'); await lecture(c.o['v@1'], '2030-11-05 10:00-11:00')
  expect(codes(await addStudents(at('automatic', '2030-10-15'), { classId: c.id, studentIds: [z], offeringIds: c.all, confirmed: [] }))).toBe('saved')
})
