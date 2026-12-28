import { beforeAll, describe, expect, it } from 'vitest'
import { hebronNow, toColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import {
  countsByEnrollment, countsByStudent, enrollmentLectures, findTaughtStudent, savedValues, studentInOffering, studentLectures,
} from '@/lib/db/queries/lecture-pages'
import { klass, member, user, year, type TestClass } from '../academics/world'
import { endEnrollment, lecture, markAsMistake, onDays, record, teach, type TestLecture } from './world'

const START = '2030-09-01'
const NOBODY = '00000000-0000-4000-8000-000000000000'
const now = hebronNow(new Date('2030-10-10T08:30:00Z')) // 11:30 in Hebron

let teacher: string
let y: string
beforeAll(async () => {
  teacher = await user('TEACHER')
  y = await year(2030)
})

type Joined = { id: string; membershipId: string; enrollmentId: string }
/** With an ID, a student who has a class already. Only one main membership can be open */
async function join(c: TestClass, startedOn = START, id?: string): Promise<Joined> {
  const studentId = id ?? (await user('STUDENT'))
  const { id: membershipId, enrollments } = await member(studentId, c, c.all, startedOn, { kind: id ? 'SUBJECT_ONLY' : 'MAIN' })
  return { id: studentId, membershipId, enrollmentId: enrollments[c.all[0]] }
}
const mark = (l: TestLecture, s: Joined, status: 'PRESENT' | 'LATE' | 'ABSENT' | null, by = teacher) => record(l, s.id, s, status, by)
type Filter = { page?: number; classId?: string; offeringId?: string }
const next = (studentId: string, filter: Filter = {}, at = now) =>
  studentLectures(db, studentId, { part: 'NEXT', page: 1, ...filter }, at)
const ended = (studentId: string, filter: Filter = {}, at = now) =>
  studentLectures(db, studentId, { part: 'ENDED', page: 1, ...filter }, at)
const days = ({ items }: { items: { day: string }[] }) => items.map(({ day }) => day)

describe('the numbers beside each student', () => {
  it('count only lectures that have started and take place', async () => {
    const c = await klass(y, 1, ['فقه@1'])
    await teach(c.all[0], teacher)
    const [a, b, quiet] = [await join(c), await join(c), await join(c, '2030-12-01')]
    const [first, second] = await onDays(c.all[0], '2030-10-01', '2030-10-02')
    const third = await lecture(c.all[0], '2030-10-10 11:30-12:30') // Has just started
    await lecture(c.all[0], '2030-10-10 11:31-12:30')
    const cancelled = await lecture(c.all[0], '2030-10-03 10:00-11:00', { status: 'CANCELLED' })
    const mistake = await lecture(c.all[0], '2030-10-04 10:00-11:00', { status: 'MISTAKE' })
    for (const l of [first, second, cancelled, mistake]) await mark(l, a, 'PRESENT')
    await mark(first, b, 'ABSENT')
    await mark(second, b, 'LATE')
    await mark(third, b, null)

    const counts = (teacherId: string | null, studentIds = [a.id, b.id, quiet.id]) =>
      countsByStudent(db, { offeringId: c.all[0], studentIds, teacherId }, now)
    const rows = [
      { studentId: a.id, present: 2, late: 0, absent: 0, notRecorded: 1 }, { studentId: b.id, present: 0, late: 1, absent: 1, notRecorded: 1 },
    ]
    for (const who of [teacher, null]) {
      const found = await counts(who)
      expect(found).toHaveLength(2)
      expect(found).toEqual(expect.arrayContaining(rows))
    }
    expect(await counts(teacher, [b.id])).toEqual([rows[1]])
    expect(await counts(await user('TEACHER'))).toEqual([])
  })
})

describe('one student for a teacher', () => {
  it('has the status in each started lecture of this offering, also from before the assignment', async () => {
    const c = await klass(y, 1, ['فقه@1', 'نحو@1'])
    const s = await join(c)
    const late = await user('TEACHER')
    await db.teacherAssignment.create({
      data: { offeringId: c.all[0], teacherId: late, startedById: late, startedOn: toColumn('2030-10-09') },
    })
    const [first] = await onDays(c.all[0], '2030-10-01', '2030-10-02', '2030-10-20')
    await onDays(c.all[1], '2030-10-01')
    await lecture(c.all[0], '2030-10-03 10:00-11:00', { status: 'CANCELLED' })
    await mark(first, s, 'ABSENT')
    const input = { offeringId: c.all[0], studentId: s.id, teacherId: late }
    expect(await studentInOffering(db, { ...input, page: 1 }, now)).toEqual({
      items: [
        { day: '2030-10-02', start: '10:00', end: '11:00', attendance: null },
        { day: '2030-10-01', start: '10:00', end: '11:00', attendance: 'ABSENT' },
      ],
      total: 2, page: 1, pages: 1,
    })
    expect(await findTaughtStudent(db, input)).toEqual({
      name: expect.stringContaining('STUDENT'), className: c.name, subject: 'فقه', semester: 'FIRST',
    })
  })

  it('gives nothing for a foreign offering, an ended assignment, a wrong ID and a student who left', async () => {
    const c = await klass(y, 1, ['فقه@1'])
    const s = await join(c)
    const [l] = await onDays(c.all[0], '2030-10-01')
    await mark(l, s, 'PRESENT')
    const mine = await user('TEACHER')
    const { id } = await teach(c.all[0], mine)
    const input = { offeringId: c.all[0], studentId: s.id, teacherId: mine }
    const nothing = async (changes: Partial<typeof input>) => {
      expect(await findTaughtStudent(db, { ...input, ...changes })).toBeNull()
      expect((await studentInOffering(db, { ...input, ...changes, page: 1 }, now)).items).toEqual([])
    }
    expect((await studentInOffering(db, { ...input, page: 1 }, now)).total).toBe(1)
    for (const wrong of [{ teacherId: await user('TEACHER') }, { offeringId: NOBODY }, { studentId: NOBODY }]) await nothing(wrong)
    await endEnrollment(s.enrollmentId, 'LEFT', '2030-10-05')
    await nothing({})
    await db.enrollment.update({ where: { id: s.enrollmentId }, data: { endedOn: null, endKind: null, endActionId: null } })
    await db.teacherAssignment.update({ where: { id }, data: { endedOn: toColumn('2030-10-05'), endedById: mine } })
    await nothing({})
  })
})

describe('the lectures of a student', () => {
  it('are those that have not ended from the nearest, and the ended ones from the newest', async () => {
    const c = await klass(y, 1, ['فقه@1'])
    const s = await join(c)
    const running = await lecture(c.all[0], '2030-10-10 11:00-12:00')
    await onDays(c.all[0], '2030-10-01', '2030-10-02', '2030-10-20', '2030-10-15')
    await lecture(c.all[0], '2030-10-10 10:30-11:30') // Has just ended
    await lecture(c.all[0], '2030-10-16 10:00-11:00', { status: 'CANCELLED' })
    await lecture(c.all[0], '2030-10-17 10:00-11:00', { status: 'MISTAKE' })
    const coming = await next(s.id)
    expect(days(coming)).toEqual(['2030-10-10', '2030-10-15', '2030-10-16', '2030-10-20'])
    expect(coming.items.map(({ cancelled }) => cancelled)).toEqual([false, false, true, false])
    expect(days(await ended(s.id))).toEqual(['2030-10-10', '2030-10-02', '2030-10-01'])
    // Recorded while the lecture runs: shown at once (10.8)
    await mark(running, s, 'PRESENT')
    expect((await next(s.id)).items[0]).toEqual({
      day: '2030-10-10', start: '11:00', end: '12:00', cancelled: false, attendance: 'PRESENT', offeringId: c.all[0],
      subject: 'فقه', semester: 'FIRST', classId: c.id, className: c.name, startDate: START, endDate: '2031-06-30',
      present: 1, late: 0, absent: 0,
    })
    await mark(running, s, 'ABSENT')
    expect((await next(s.id)).items[0].attendance).toBe('ABSENT')
    await mark(running, s, 'LATE')
    expect((await next(s.id)).items[0]).toMatchObject({ attendance: 'LATE', present: 0, late: 1, absent: 0 })
  })

  it('show no status of a cancelled lecture, and no mistake', async () => {
    const c = await klass(y, 1, ['فقه@1'])
    const s = await join(c)
    await mark(await lecture(c.all[0], '2030-10-01 10:00-11:00', { status: 'CANCELLED' }), s, 'ABSENT')
    await mark(await lecture(c.all[0], '2030-10-02 10:00-11:00', { status: 'MISTAKE' }), s, 'ABSENT')
    expect((await ended(s.id)).items).toMatchObject([{ day: '2030-10-01', cancelled: true, attendance: null, present: 0, late: 0, absent: 0 }])
  })

  it('end with the enrollment: only what was added until the last day, and what was recorded', async () => {
    const c = await klass(y, 1, ['فقه@1'])
    const [left, moved] = [await join(c), await join(c)]
    const add = (day: string, created: string) => lecture(c.all[0], `${day} 10:00-11:00`, { created })
    await add('2030-09-18', '2030-09-01')
    await add('2030-09-19', '2030-09-20') // Added on the last day
    await add('2030-09-17', '2030-09-21') // Added after it
    await add('2030-09-20', '2030-09-01')
    await add('2030-09-21', '2030-09-01')
    const recorded = await add('2030-09-16', '2030-09-25')
    const later = await add('2030-09-30', '2030-09-25')
    await mark(recorded, left, 'PRESENT')
    await mark(later, left, 'ABSENT')
    await endEnrollment(left.enrollmentId, 'LEFT', '2030-09-20')
    await endEnrollment(moved.enrollmentId, 'TRANSFERRED', '2030-09-20') // The last day is September 19
    expect(days(await ended(left.id))).toEqual(['2030-09-30', '2030-09-20', '2030-09-19', '2030-09-18', '2030-09-16'])
    expect(days(await ended(moved.id))).toEqual(['2030-09-18'])
    expect(await next(left.id)).toEqual({ items: [], total: 0, page: 1, pages: 1 })
  })

  it('stay with the old class after a transfer to another offering of the same subject', async () => {
    const [a, b] = [await klass(y, 1, ['فقه@1']), await klass(y, 1, ['فقه@1'])]
    const s = await join(a)
    const [first] = await onDays(a.all[0], '2030-09-10', '2030-09-20')
    await mark(first, s, 'ABSENT')
    await endEnrollment(s.enrollmentId, 'TRANSFERRED', '2030-10-01')
    await join(b, '2030-10-01', s.id)
    await onDays(b.all[0], '2030-09-15', '2030-10-05')
    const { items } = await ended(s.id)
    expect(items.map((l) => [l.className, l.day, l.attendance, l.absent])).toEqual([
      [a.name, '2030-09-20', null, 1], [a.name, '2030-09-10', 'ABSENT', 1], [b.name, '2030-10-05', null, 0],
    ])
    expect(days(await ended(s.id, { classId: a.id }))).toEqual(['2030-09-20', '2030-09-10'])
    expect(days(await ended(s.id, { classId: a.id, offeringId: b.all[0] }))).toEqual([])
    // The new teacher does not see it (5.11)
    const mine = await user('TEACHER')
    await teach(b.all[0], mine)
    expect(days(await studentInOffering(db, { offeringId: b.all[0], studentId: s.id, teacherId: mine, page: 1 }, now))).toEqual(['2030-10-05'])
    expect((await studentInOffering(db, { offeringId: a.all[0], studentId: s.id, teacherId: mine, page: 1 }, now)).total).toBe(0)
  })

  it('are apart for a repeated subject, the newest year first', async () => {
    const [before, after] = [await klass(y, 1, ['فقه@1']), await klass(await year(2031), 1, ['فقه@1'])]
    const s = await join(before)
    await join(after, '2031-09-01', s.id)
    const [old] = await onDays(before.all[0], '2030-10-01')
    await mark(old, s, 'ABSENT')
    await onDays(after.all[0], '2031-10-01')
    const { items } = await ended(s.id, {}, hebronNow(new Date('2031-11-01T08:00:00Z')))
    expect(items.map((l) => [l.className, l.startDate, l.absent])).toEqual([[after.name, '2031-09-01', 0], [before.name, START, 1]])
  })

  it('have the totals of the whole subject on every page', async () => {
    const c = await klass(y, 1, ['فقه@1', 'نحو@1'])
    const s = await join(c)
    const lectures: TestLecture[] = []
    for (let i = 1; i <= 25; i++) lectures.push((await onDays(c.o['فقه@1'], `2030-09-${String(i).padStart(2, '0')}`))[0])
    await onDays(c.o['نحو@1'], '2030-09-10')
    for (const [i, l] of lectures.entries()) await mark(l, s, i % 5 ? 'PRESENT' : 'ABSENT')
    const [one, two] = [await ended(s.id), await ended(s.id, { page: 2 })]
    expect([one.items.length, one.total, two.items.length, two.pages]).toEqual([20, 26, 6, 2])
    expect(two.items.map((l) => [l.subject, l.present, l.absent])).toEqual([...Array(5).fill(['فقه', 20, 5]), ['نحو', 0, 0]])
    expect(await ended(s.id, { page: 9 })).toEqual(two)
  })

  it('never belong to another student', async () => {
    const [c, other] = [await klass(y, 1, ['فقه@1']), await klass(y, 1, ['نحو@1'])]
    const [s, stranger] = [await join(c), await join(other)]
    const [l] = await onDays(other.all[0], '2030-10-01')
    await mark(l, stranger, 'PRESENT')
    for (const filter of [{}, { classId: other.id }, { offeringId: other.all[0] }]) {
      expect((await ended(s.id, filter)).items).toEqual([])
    }
  })
})

describe('what only admin sees', () => {
  it('has the attendance of a class that is marked as a mistake, with its own totals', async () => {
    const [c, right] = [await klass(y, 1, ['فقه@1']), await klass(y, 1, ['نحو@1'])]
    const s = await join(c)
    const ok = await join(right, START, s.id)
    const [l1, l2] = await onDays(c.all[0], '2030-10-01', '2030-10-02', '2030-10-03')
    await onDays(right.all[0], '2030-10-04')
    await mark(l1, s, 'PRESENT')
    await mark(l2, s, 'ABSENT')
    const counts = async () => (await countsByEnrollment(db, s.id, now)).sort((a, b) => b.present - a.present)
    expect(await counts()).toEqual([
      { enrollmentId: s.enrollmentId, mistake: false, present: 1, late: 0, absent: 1, notRecorded: 1 },
      { enrollmentId: ok.enrollmentId, mistake: false, present: 0, late: 0, absent: 0, notRecorded: 1 },
    ])
    await endEnrollment(s.enrollmentId, 'MISTAKE', '2030-10-05')
    await markAsMistake(s.membershipId)
    expect(days(await ended(s.id))).toEqual(['2030-10-04'])
    expect(await counts()).toEqual([
      { enrollmentId: s.enrollmentId, mistake: true, present: 1, late: 0, absent: 1, notRecorded: 0 },
      { enrollmentId: ok.enrollmentId, mistake: false, present: 0, late: 0, absent: 0, notRecorded: 1 },
    ])
    const page = await enrollmentLectures(db, { studentId: s.id, enrollmentId: s.enrollmentId, page: 1 }, now)
    expect(page.items).toEqual([
      { ...l2, attendance: 'ABSENT', className: c.name, mistake: true }, { ...l1, attendance: 'PRESENT', className: c.name, mistake: true },
    ])
    expect((await savedValues(db, l1.id)).map(({ mistake }) => mistake)).toEqual([true])
  })

  it('has cancelled lectures, and a lecture added by mistake only with a recorded status', async () => {
    const c = await klass(y, 1, ['فقه@1'])
    const s = await join(c)
    const add = (day: string, status: 'CANCELLED' | 'MISTAKE') => lecture(c.all[0], `${day} 10:00-11:00`, { status })
    await mark(await add('2030-10-01', 'CANCELLED'), s, 'PRESENT')
    await mark(await add('2030-10-02', 'MISTAKE'), s, 'PRESENT')
    await add('2030-10-03', 'MISTAKE')
    await onDays(c.all[0], '2030-10-04', '2030-10-20')
    const { items } = await enrollmentLectures(db, { studentId: s.id, enrollmentId: s.enrollmentId, page: 1 }, now)
    expect(items.map((l) => [l.day, l.status, l.attendance])).toEqual([
      ['2030-10-04', 'SCHEDULED', null], ['2030-10-02', 'MISTAKE', 'PRESENT'], ['2030-10-01', 'CANCELLED', 'PRESENT'],
    ])
    expect(await countsByEnrollment(db, s.id, now))
      .toEqual([{ enrollmentId: s.enrollmentId, mistake: false, present: 0, late: 0, absent: 0, notRecorded: 1 }])
  })

  it('has pages of 20 for one enrollment, and nothing for an enrollment of another student', async () => {
    const c = await klass(y, 1, ['فقه@1'])
    const [s, stranger] = [await join(c), await join(c)]
    for (let i = 1; i <= 21; i++) await onDays(c.all[0], `2030-09-${String(i).padStart(2, '0')}`)
    const page = (number: number, enrollmentId = s.enrollmentId) =>
      enrollmentLectures(db, { studentId: s.id, enrollmentId, page: number }, now)
    expect(await page(1)).toMatchObject({ total: 21, pages: 2, items: { length: 20 } })
    expect(days(await page(2))).toEqual(['2030-09-01'])
    expect(await page(3)).toEqual(await page(2))
    expect((await page(1, stranger.enrollmentId)).total).toBe(0)
  })

  it('has every saved value with the name and the time, the last one first', async () => {
    const c = await klass(y, 1, ['فقه@1'])
    const [a, b] = [await join(c), await join(c)]
    const [l, other] = await onDays(c.all[0], '2030-10-01', '2030-10-02')
    const admin = await user('ADMIN')
    await mark(other, a, 'ABSENT')
    await mark(l, b, 'PRESENT')
    await mark(l, a, 'PRESENT')
    await new Promise((resolve) => setTimeout(resolve, 5))
    await mark(l, a, null, admin)
    const names = new Map((await db.user.findMany()).map((row) => [row.id, row.fullName]))
    const row = (s: Joined, status: string | null, by: string) =>
      ({ studentId: s.id, name: names.get(s.id), status, savedBy: names.get(by), savedAt: expect.any(Date), mistake: false })
    expect(await savedValues(db, l.id)).toEqual([row(a, null, admin), row(a, 'PRESENT', teacher), row(b, 'PRESENT', teacher)])
    expect(await savedValues(db, NOBODY)).toEqual([])
  })
})
