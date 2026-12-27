import { randomUUID } from 'node:crypto'
import { beforeAll, it } from 'vitest'
import { db } from '@/lib/db'
import { saveAttendance as sharedSave } from './shared-save.tools'
import { hebronNow, toColumn } from '@/lib/academics/calendar'
import { insertLectures } from '@/lib/db/queries/lectures'
import { createLectures, previewWeekly, updateLectures } from '@/lib/lectures/lectures'
import type { Choice } from '@/lib/bulk-save'
import { saveAttendance, type Status } from '@/lib/lectures/attendance'
import { weeklySlots } from '@/lib/lectures/time'
import type { Outcome } from '@/lib/academics/change'
import { median, ms } from './tools'

const codes = (r: Outcome<unknown>) =>
  !r.success && 'warnings' in r ? r.warnings.flatMap((g) => g.warnings.map((w) => w.code)).sort().join(' ') : r.success ? 'saved' : r.error
let admin: string, teacher: string
const by = (id: string, role: 'ADMIN' | 'TEACHER', instant: Date) => ({ actor: { id, role }, ipAddress: null, clock: () => instant })
beforeAll(async () => {
  admin = (await db.user.findFirstOrThrow({ where: { role: 'ADMIN' } })).id
  teacher = (await db.user.findFirstOrThrow({ where: { role: 'TEACHER' } })).id
})

it.skipIf(process.env.S)('200 weekly lectures', async () => {
  const [{ y }] = await db.$queryRaw<{ y: string }[]>`SELECT id::text AS y FROM academic_years ORDER BY start_date DESC LIMIT 1`
  const [busy] = await db.$queryRaw<{ id: string }[]>`SELECT o.id::text FROM offerings o WHERE academic_year_id = ${y}::uuid AND semester = 'SECOND' LIMIT 1`
  const times = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [{ weekday, start: '08:00', end: '13:00' }, { weekday, start: '15:00', end: '18:00' }])
  const w = weeklySlots(times, '2030-02-01', '2030-05-10', [])
  if ('error' in w) throw new Error(w.error)
  const slots = w.create.slice(0, 200)
  const now = new Date('2030-01-01T10:00:00Z'), ctx = by(admin, 'ADMIN', now)
  const [preview] = await ms(() => previewWeekly(db, { offeringId: busy.id, times, from: '2030-02-01', to: '2030-05-10' }, hebronNow(now)))
  const [check, first] = await ms(() => createLectures(ctx, { offeringId: busy.id, lectures: slots, confirmed: [] }))
  if (first.success || !('warnings' in first)) throw new Error('no warnings ' + codes(first))
  const [saved, second] = await ms(() => createLectures(ctx, { offeringId: busy.id, lectures: slots, confirmed: first.warnings.map((g) => g.fingerprint) }))
  const ids = second.success ? second.data.ids : []
  const [moved, third] = await ms(() => updateLectures(ctx, { lectures: ids.map((id, i) => ({ id, ...slots[i] })).filter((_, i) => i % 2 === 0), start: '19:00', end: '20:00', confirmed: [] }))
  console.log({ lectures: slots.length, preview, check, warnings: codes(first), saved, result: codes(second), moved, third: codes(third) })
})

it('saving attendance', async () => {
  // One offering with n students of its own, in the last year
  const [y] = await db.$queryRaw<{ id: string }[]>`SELECT id::text FROM academic_years ORDER BY start_date DESC LIMIT 1`
  const room = async (n: number, day: string) => {
    const s = Array.from({ length: n }, () => randomUUID())
    const subject = await db.subject.create({ data: { name: randomUUID() } })
    const offering = await db.offering.create({ data: { subjectId: subject.id, academicYearId: y.id, semester: 'SECOND' } })
    const c = await db.class.create({ data: { name: randomUUID(), academicYearId: y.id, studyYear: 1 } })
    await db.user.createMany({ data: s.map((id) => ({ id, fullName: 'س' + id.slice(0, 4), phoneNumber: '0599000000', idNumberHmac: id, idNumberLast4: '0000', role: 'STUDENT' })) })
    await db.$executeRaw`
      WITH a AS (INSERT INTO student_actions (id, student_id, created_at) SELECT gen_random_uuid(), x, now() FROM unnest(${s}::uuid[]) x RETURNING id, student_id),
      m AS (INSERT INTO class_memberships (id, student_id, class_id, kind, started_on, start_action_id, opened_at, updated_at, result, result_at, result_action_id)
        SELECT gen_random_uuid(), a.student_id, ${c.id}::uuid, 'MAIN', '2030-02-01', a.id, now(), now(), 'PASSED', now(), a.id FROM a RETURNING id, student_id, start_action_id)
      INSERT INTO enrollments (id, student_id, membership_id, offering_id, counted_study_year, counted_year_source, started_on, start_action_id, updated_at)
      SELECT gen_random_uuid(), m.student_id, m.id, ${offering.id}::uuid, 1, 'CLASS', '2030-02-01', m.start_action_id, now() FROM m`
    await db.teacherAssignment.create({ data: { offeringId: offering.id, teacherId: teacher, startedById: admin, startedOn: toColumn('2030-02-01') } })
    const lecture = async (d: string) => { const l = { id: randomUUID(), offeringId: offering.id, day: d, start: '10:00', end: '11:00' }; await insertLectures(db, [l], new Date('2030-02-01T08:00:00Z')); return l }
    return { s, lecture, l: await lecture(day) }
  }
  const all = (s: string[]): Choice<Status>[] => s.map((id) => ({ id, value: 'PRESENT', seen: [null] }))
  const save = async (l: { id: string; day: string; start: string; end: string }, s: string[], how = saveAttendance) => {
    const when = new Date(`${l.day}T12:00:00Z`)
    return how(by(teacher, 'TEACHER', when), when, { lecture: l, choices: all(s), confirmed: [] })
  }
  for (const n of [40, 100, 250]) {
    const { s, l, lecture } = await room(n, '2030-05-20')
    await save(l, s)
    const again = await median(9, () => save(l, s))
    const times: number[] = []
    for (let i = 1; i < 10; i++) { const x = await lecture(`2030-04-0${i}`); const [t, r] = await ms(() => save(x, s)); if (!r.success || !r.data.saved) throw new Error(codes(r)); times.push(t) }
    console.log({ students: n, newStatuses: times.sort((a, b) => a - b)[4], nothingToDo: again })
  }
  const rooms = []; for (let i = 0; i < 60; i++) rooms.push(await room(40, '2030-05-21'))
  const [busy] = await db.$queryRaw<{ id: string }[]>`SELECT id::text FROM offerings LIMIT 1`
  for (const shared of [false, true, false, true]) {
    const day = `2030-0${3 + (n += 1)}-15`
    const ls = await Promise.all(rooms.map((r) => r.lecture(day)))
    const slots = weeklySlots([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '19:00', end: '22:00' })), '2032-02-01', '2032-08-10', [])
    if ('error' in slots) throw new Error()
    const one: number[] = [], results: string[] = []
    const go = (i: number) => save(ls[i], rooms[i].s, shared ? sharedSave : saveAttendance)
    const [total] = await ms(() => Promise.all([
      createLectures(by(admin, 'ADMIN', new Date('2032-01-01T10:00:00Z')), { offeringId: busy.id, lectures: slots.create.slice(0, 190), confirmed: [] }),
      ...ls.map(async (_, i) => { const [t, r] = await ms(() => go(i)); one.push(t); results.push(codes(r)) }),
    ]))
    one.sort((a, b) => a - b)
    console.log({ lock: shared ? 'shared' : 'lecture', total, median: one[30], slowest: one[59], results: [...new Set(results)] })
  }
})
let n = 0
