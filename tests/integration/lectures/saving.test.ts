import { beforeAll, describe, expect, it } from 'vitest'
import type { Outcome } from '@/lib/academics'
import { db } from '@/lib/db'
import { closeLectures, saveAttendance, updateLectures, type SaveResult } from '@/lib/lectures'
import {
  at, codes, confirm, entriesOf, failsWithItsAuditEntry, klass, member, unchanged, user, year, type TestClass,
} from '../academics/world'
import {
  endEnrollment, lecture, list, mark, markAsMistake, record, save, teach, type Recorder, type TestLecture,
} from './world'

const NOBODY = '00000000-0000-4000-8000-000000000000'
const START = '2030-09-01'
const DAY = '2030-10-05'

let admin: Recorder
let t1: Recorder
let t2: Recorder
let stranger: Recorder
let y: string
beforeAll(async () => {
  admin = { id: await user('ADMIN'), role: 'ADMIN' }
  t1 = { id: await user('TEACHER'), role: 'TEACHER' }
  t2 = { id: await user('TEACHER'), role: 'TEACHER' }
  stranger = { id: await user('TEACHER'), role: 'TEACHER' }
  y = await year(2030)
})

type Student = { id: string; membershipId: string; enrollmentId: string }
async function join(c: TestClass, startedOn = START): Promise<Student> {
  const id = await user('STUDENT')
  const { id: membershipId, enrollments } = await member(id, c, c.all, startedOn)
  return { id, membershipId, enrollmentId: enrollments[c.all[0]] }
}

let rooms = 0
/** A class with two teachers, this many students and one lecture */
async function room(size: number, slot = `${DAY} 10:00-11:00`) {
  const c = await klass(y, 1, [`saving ${++rooms}@1`])
  const students: Student[] = []
  for (let i = 0; i < size; i++) students.push(await join(c))
  await teach(c.all[0], t1.id)
  await teach(c.all[0], t2.id)
  return { c, students, ids: students.map(({ id }) => id), l: await lecture(c.all[0], slot) }
}

const stored = async ({ id }: TestLecture) =>
  Object.fromEntries((await db.attendance.findMany({ where: { lectureId: id } })).map((a) => [a.studentId, a.status]))
const history = (l: TestLecture, studentId: string) => db.attendanceValue.findMany({
  where: { lectureId: l.id, studentId }, orderBy: { savedAt: 'asc' }, select: { status: true, savedById: true },
})
const saved = (values: object, notInList = 0) => ({ success: true, data: { saved: true, notInList, values } })
const answer = async (outcome: Promise<Outcome<SaveResult>>) => codes(await outcome)

describe('who may record, and when', () => {
  it('starts at the start time, for everyone', async () => {
    const { l, ids: [s] } = await room(1)
    const early = { when: `${DAY}T06:59:59.999Z` } // 09:59 in Hebron
    for (const actor of [t1, admin]) {
      expect(await unchanged(() => answer(save(l, actor, [mark(s, 'PRESENT')], early)))).toBe('lectures.notStarted')
    }
    expect(await answer(save(l, t1, [mark(s, 'PRESENT')], { when: `${DAY}T07:00:00Z` }))).toBe('saved')
  })

  it('ends for teachers with the day in Hebron, and never for admin', async () => {
    const { l, ids: [s] } = await room(1)
    const night = { when: `${DAY}T21:00:00Z` } // Midnight in Hebron
    expect(await answer(save(l, t1, [mark(s, 'PRESENT')], { when: `${DAY}T20:59:59.999Z` }))).toBe('saved')
    expect(await unchanged(() => answer(save(l, t1, [mark(s, 'ABSENT', 'PRESENT')], night)))).toBe('lectures.dayEnded')
    expect(await answer(save(l, admin, [mark(s, 'ABSENT', 'PRESENT')], night))).toBe('saved')
    expect(await answer(save(l, admin, [mark(s, null, 'ABSENT')], { when: '2033-01-01T10:00:00Z' }))).toBe('saved')
  })

  it('decides by the time of arrival, also when the saving waits until the next day', async () => {
    const { l, ids: [s] } = await room(1)
    const input = { lecture: { id: l.id, day: l.day, start: l.start, end: l.end }, choices: [mark(s, 'PRESENT')], confirmed: [] }
    const ctx = { actor: t1, ipAddress: null, clock: () => new Date(`${DAY}T21:00:05Z`) }
    expect(await answer(saveAttendance(ctx, new Date(`${DAY}T21:00:00Z`), input))).toBe('lectures.dayEnded')
    expect(await answer(saveAttendance(ctx, new Date(`${DAY}T20:59:59Z`), input))).toBe('saved')
  })

  it('lets admin record for an offering without a teacher', async () => {
    const c = await klass(y, 1, ['saving alone@1'])
    const s = await join(c)
    const l = await lecture(c.all[0], `${DAY} 10:00-11:00`)
    expect(await answer(save(l, admin, [mark(s.id, 'ABSENT')]))).toBe('saved')
  })

  it('follows a lecture to its new day', async () => {
    const { l, ids: [s] } = await room(1)
    const day = '2030-10-20'
    expect(codes(await updateLectures(at(admin.id, DAY), { lectures: [l], day, start: '10:00', end: '11:00', confirmed: [] }))).toBe('saved')
    // The page still shows the old day
    expect(await unchanged(() => answer(save(l, t1, [mark(s, 'PRESENT')])))).toBe('academics.staleData')
    const moved = { ...l, day }
    expect(await answer(save(moved, t1, [mark(s, 'PRESENT')], { when: `${DAY}T12:00:00Z` }))).toBe('lectures.notStarted')
    expect(await answer(save(moved, t1, [mark(s, 'PRESENT')]))).toBe('saved')
  })

  it('answers the permission before the time, and the same for each reason', async () => {
    const { l, c, ids: [s] } = await room(1)
    const choices = [mark(s, 'PRESENT')]
    const forbidden = async (shown: TestLecture, actor: Recorder, when?: string) =>
      expect(await unchanged(() => save(shown, actor, choices, { when })))
        .toEqual({ success: false, error: 'auth.actionForbidden', field: undefined })
    for (const when of [`${DAY}T06:00:00Z`, `${DAY}T12:00:00Z`, `${DAY}T22:00:00Z`]) {
      await forbidden(l, stranger, when)
      await forbidden({ ...l, id: NOBODY }, t1, when)
    }
    await forbidden({ ...l, start: '09:00' }, stranger) // Does not tell that the times are wrong
    await forbidden(await lecture(c.all[0], `${DAY} 12:00-13:00`, { status: 'MISTAKE' }), t1)
    await forbidden(await lecture(c.all[0], `${DAY} 14:00-15:00`, { status: 'CANCELLED' }), stranger)
    await db.teacherAssignment.updateMany({
      where: { offeringId: c.all[0], teacherId: t1.id }, data: { endedOn: new Date(DAY), endedById: admin.id },
    })
    await forbidden(l, t1) // 11.6
    expect(await answer(save(l, t2, choices))).toBe('saved')
  })

  it('refuses students, a claimed role, a deactivated teacher and automatic changes', async () => {
    const { l, ids: [s], c } = await room(1)
    const run = (actor: unknown) => unchanged(() => save(l, actor as Recorder, [mark(s, 'PRESENT')]))
    const gone = await user('TEACHER')
    await teach(c.all[0], gone)
    await db.user.update({ where: { id: gone }, data: { deactivatedAt: new Date() } })
    const actors = [{ id: s, role: 'STUDENT' }, { id: s, role: 'ADMIN' }, { id: t1.id, role: 'ADMIN' }, { id: gone, role: 'TEACHER' }, 'automatic']
    for (const actor of actors) expect(codes(await run(actor))).toBe('auth.actionForbidden')
  })

  it('refuses a cancelled lecture, and for admin a mistake and a wrong ID', async () => {
    const { l, c, ids: [s] } = await room(1)
    const cancelled = await lecture(c.all[0], `${DAY} 12:00-13:00`)
    expect(codes(await closeLectures(at(admin.id, DAY), { lectures: [cancelled], status: 'CANCELLED', confirmed: [] }))).toBe('saved')
    const wrong = await lecture(c.all[0], `${DAY} 14:00-15:00`, { status: 'MISTAKE' })
    const stale = async (shown: TestLecture, actor: Recorder) =>
      expect(await unchanged(() => answer(save(shown, actor, [mark(s, 'PRESENT')])))).toBe('academics.staleData')
    await stale(cancelled, t1)
    await stale(cancelled, admin)
    await stale(wrong, admin)
    await stale({ ...l, id: NOBODY }, admin)
    await stale({ ...l, end: '11:30' }, admin)
  })
})

describe('what is saved', () => {
  it('saves all choices of the page together, and answers with the list', async () => {
    const { l, ids: [a, b, d] } = await room(3)
    expect(await save(l, t1, [mark(a, 'PRESENT'), mark(b, 'ABSENT')])).toEqual(saved({ [a]: 'PRESENT', [b]: 'ABSENT', [d]: null }))
    expect(await stored(l)).toEqual({ [a]: 'PRESENT', [b]: 'ABSENT' }) // Nobody becomes absent alone (6.1)
  })

  it('connects the status to the enrollment and the class', async () => {
    const { l, students: [s] } = await room(1)
    await save(l, t1, [mark(s.id, 'PRESENT')])
    expect(await db.attendance.findFirst({ where: { lectureId: l.id } }))
      .toMatchObject({ studentId: s.id, enrollmentId: s.enrollmentId, membershipId: s.membershipId, status: 'PRESENT' })
  })

  it('lets another teacher and admin change it, and keeps every value', async () => {
    const { l, ids: [s] } = await room(1)
    await save(l, t1, [mark(s, 'PRESENT')])
    await save(l, t2, [mark(s, 'ABSENT', 'PRESENT')], { when: `${DAY}T12:01:00Z` })
    expect(await save(l, admin, [mark(s, null, 'ABSENT')], { when: `${DAY}T12:02:00Z` })).toEqual(saved({ [s]: null }))
    expect(await stored(l)).toEqual({ [s]: null })
    expect(await history(l, s)).toEqual([
      { status: 'PRESENT', savedById: t1.id }, { status: 'ABSENT', savedById: t2.id }, { status: null, savedById: admin.id },
    ])
  })

  it('writes one entry for each student, and none for a status that stays', async () => {
    const { l, c, ids: [a, b, d] } = await room(3)
    const details = (studentId: string, old: string | null, status: string | null) => ({
      lectureId: l.id, offeringId: l.offeringId, day: DAY, start: '10:00', end: '11:00', studentId, classId: c.id,
      old, new: status, warnings: [],
    })
    const entry = (action: string, ...rest: Parameters<typeof details>) => ({ userId: t1.id, action, details: details(...rest) })
    // The entries of one request have no order
    const expectBoth = ({ entries }: { entries: unknown[] }, both: [object, object]) => {
      expect(entries).toHaveLength(2)
      expect(entries).toEqual(expect.arrayContaining(both))
    }
    const first = await entriesOf(() => save(l, t1, [mark(a, 'PRESENT'), mark(b, 'ABSENT'), mark(d, null, 'PRESENT')]))
    expectBoth(first, [entry('attendance_recorded', a, null, 'PRESENT'), entry('attendance_recorded', b, null, 'ABSENT')])
    const second = await entriesOf(() => save(l, t1, [mark(a, 'ABSENT', 'PRESENT'), mark(b, null, 'ABSENT')]))
    expectBoth(second, [entry('attendance_changed', a, 'PRESENT', 'ABSENT'), entry('attendance_cleared', b, 'ABSENT', null)])
  })

  it('saves a student who came late, and a change from absent to late, with the audit log', async () => {
    const { l, ids: [a, b] } = await room(2)
    expect(await save(l, t1, [mark(a, 'ABSENT'), mark(b, 'LATE')])).toEqual(saved({ [a]: 'ABSENT', [b]: 'LATE' }))
    const { data, entries } = await entriesOf(() => save(l, t1, [mark(a, 'LATE', 'ABSENT')]))
    expect(data).toEqual(saved({ [a]: 'LATE', [b]: 'LATE' }))
    expect(entries).toMatchObject([{ action: 'attendance_changed', details: { studentId: a, old: 'ABSENT', new: 'LATE' } }])
    expect(await stored(l)).toEqual({ [a]: 'LATE', [b]: 'LATE' })
  })

  it('changes nothing when the same request comes again after a lost answer', async () => {
    const { l, ids: [a, b] } = await room(2)
    const first = await save(l, t1, [mark(a, 'PRESENT'), mark(b, 'ABSENT')])
    const again = await unchanged(() => save(l, t1, [mark(a, 'PRESENT', null, 'PRESENT'), mark(b, 'ABSENT', null, 'ABSENT')]))
    expect(again).toEqual(first)
    // The teacher changed the choice after the lost answer: no message about another person
    expect(await save(l, t1, [mark(a, 'ABSENT', null, 'PRESENT')])).toEqual(saved({ [a]: 'ABSENT', [b]: 'ABSENT' }))
  })

  it('saves nothing without its audit entry', async () => {
    const { l, ids: [s] } = await room(1)
    const input = { lecture: { id: l.id, day: l.day, start: l.start, end: l.end }, choices: [mark(s, 'PRESENT')], confirmed: [] }
    await failsWithItsAuditEntry(at(admin.id, DAY), (ctx) => saveAttendance(ctx, new Date(`${DAY}T12:00:00Z`), input))
  })
})

describe('another person saved something else', () => {
  it('saves nothing of the request and tells what is saved; the next save wins', async () => {
    const { l, ids: [a, b] } = await room(2)
    await save(l, t1, [mark(a, 'ABSENT')])
    const conflict = { success: true, data: { saved: false, conflicts: [{ id: a, value: 'ABSENT' }] } }
    expect(await unchanged(() => save(l, t2, [mark(a, 'PRESENT'), mark(b, 'PRESENT')]))).toEqual(conflict)
    expect(await save(l, t2, [mark(a, 'PRESENT', 'ABSENT'), mark(b, 'PRESENT')])).toEqual(saved({ [a]: 'PRESENT', [b]: 'PRESENT' }))
  })

  it('is no conflict when both chose the same, or different students', async () => {
    const { l, ids: [a, b, d] } = await room(3)
    await save(l, t1, [mark(a, 'ABSENT'), mark(b, 'PRESENT')])
    expect(await save(l, t2, [mark(a, 'ABSENT'), mark(d, 'PRESENT')]))
      .toEqual(saved({ [a]: 'ABSENT', [b]: 'PRESENT', [d]: 'PRESENT' }))
  })
})

describe('students who are not on the list', () => {
  it('are only counted, and the others are saved', async () => {
    const { l, ids: [s] } = await room(1)
    const other = await room(1)
    const choices = [mark(other.ids[0], 'PRESENT'), mark(NOBODY, 'ABSENT'), mark(s, 'PRESENT')]
    expect(await save(l, t1, choices)).toEqual(saved({ [s]: 'PRESENT' }, 2))
    expect(await save(l, admin, choices.slice(0, 2))).toEqual(saved({ [s]: 'PRESENT' }, 2))
    expect(await stored(l)).toEqual({ [s]: 'PRESENT' })
  })

  it('can be recorded by admin after W26: one who left, one who joined later, one with a deactivated account', async () => {
    const { l, c, students: [stays, left, off] } = await room(3)
    const later = await join(c, '2030-11-01')
    await endEnrollment(left.enrollmentId, 'LEFT', '2030-10-01')
    await db.user.update({ where: { id: off.id }, data: { deactivatedAt: new Date('2030-09-20T10:00:00Z') } })
    const ids = [left.id, later.id, off.id]
    const choices = [mark(stays.id, 'PRESENT'), ...ids.map((id) => mark(id, 'PRESENT'))]

    // A teacher gets no sign of who they are
    expect(await save(l, t1, choices)).toEqual(saved({ [stays.id]: 'PRESENT' }, 3))

    const outcome = await unchanged(() => save(l, admin, choices))
    const groups = !outcome.success && 'warnings' in outcome ? outcome.warnings : []
    expect(groups.map((g) => g.student!.id).sort()).toEqual([...ids].sort())
    expect(groups.map((g) => g.warnings)).toEqual(ids.map(() => [{ code: 'W26', params: {} }]))

    // One is taken out of the warning, the others are confirmed
    const rest = choices.filter(({ id }) => id !== off.id)
    const prints = groups.filter((g) => g.student!.id !== off.id).map((g) => g.fingerprint)
    const { data, entries } = await entriesOf(() => save(l, admin, rest, { confirmed: prints }))
    expect(data).toEqual(saved({ [stays.id]: 'PRESENT', [left.id]: 'PRESENT', [later.id]: 'PRESENT' }))
    expect(entries).toHaveLength(2)
    for (const entry of entries) expect(entry).toMatchObject({ details: { classId: c.id, warnings: [{ code: 'W26' }] } })

    // Now they are on the list, also for the teacher
    expect((await list(l.id)).map((row) => row.studentId).sort()).toEqual([stays.id, left.id, later.id].sort())
    expect(await save(l, t1, [mark(left.id, 'ABSENT', 'PRESENT')])).toMatchObject({ data: { notInList: 0, values: { [left.id]: 'ABSENT' } } })
    // Back to "not recorded": no longer on the list
    await save(l, admin, [mark(later.id, null, 'PRESENT')])
    expect((await list(l.id)).map((row) => row.studentId).sort()).toEqual([stays.id, left.id].sort())
  })

  it('come with the class that is nearest to the lecture day', async () => {
    const { l, c, students: [s] } = await room(1, '2030-11-15 10:00-11:00')
    await endEnrollment(s.enrollmentId, 'LEFT', '2030-09-10')
    const again = await member(s.id, c, c.all, '2030-10-20', { leftOn: '2030-11-10' })
    await confirm('W26', (confirmed) => save(l, admin, [mark(s.id, 'PRESENT')], { confirmed }))
    expect(await db.attendance.findFirst({ where: { lectureId: l.id } })).toMatchObject({ membershipId: again.id })
  })

  it('are not recorded again when their attendance is hidden by a mistake', async () => {
    const { l, c, students: [s] } = await room(1)
    await record(l, s.id, s, 'PRESENT', t1.id)
    await endEnrollment(s.enrollmentId, 'MISTAKE', DAY)
    await markAsMistake(s.membershipId)
    await member(s.id, c, c.all, '2030-11-01') // The right enrollment, after the lecture
    expect(await unchanged(() => save(l, admin, [mark(s.id, 'ABSENT', 'PRESENT')]))).toEqual(saved({}, 1))
  })
})
