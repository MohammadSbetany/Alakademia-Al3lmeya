import { beforeAll, describe, expect, it } from 'vitest'
import { hebronNow, toColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import {
  getStudentAttendance, getStudentLectures, getTeacherLecture, getTeacherLectures, getTeacherOfferingLectures, getTeacherStudent,
} from '@/lib/lectures'
import { klass, member, unchanged, user, year, type TestClass } from '../academics/world'
import { findSecrets } from '../setup/no-secrets'
import { endEnrollment, lecture, mark, record, save, teach, type TestLecture } from './world'

const START = '2030-09-01'
const NOBODY = '00000000-0000-4000-8000-000000000000'
const now = hebronNow(new Date('2030-10-10T08:30:00Z')) // 11:30 in Hebron

let teacher: string
let stranger: string // A teacher of another offering
let c: TestClass
let other: TestClass
let offeringId: string
let ali: string
let omar: string
let left: string
let foreign: string
let l: Record<'old' | 'recorded' | 'cancelled' | 'mistake' | 'running' | 'later' | 'next', TestLecture>
let theirs: TestLecture

beforeAll(async () => {
  const y = await year(2030)
  teacher = await user('TEACHER', 'Teacher')
  stranger = await user('TEACHER', 'Stranger')
  c = await klass(y, 1, ['فقه@1'])
  other = await klass(y, 1, ['نحو@1'])
  offeringId = c.all[0]
  await teach(offeringId, teacher)
  await teach(other.all[0], stranger)
  ;[ali, omar, left, foreign] = [
    await user('STUDENT', 'Ali'), await user('STUDENT', 'Omar'), await user('STUDENT', 'Left'), await user('STUDENT', 'Foreign'),
  ]
  const through = async (id: string, k: TestClass) => {
    const { id: membershipId, enrollments } = await member(id, k, k.all, START)
    return { membershipId, enrollmentId: enrollments[k.all[0]] }
  }
  const [a, b, d] = [await through(ali, c), await through(omar, c), await through(left, c)]
  await through(foreign, other)
  const add = (slot: string, status?: 'CANCELLED' | 'MISTAKE') => lecture(offeringId, slot, { status })
  l = {
    old: await add('2030-10-01 10:00-11:00'),
    recorded: await add('2030-10-02 10:00-11:00'),
    cancelled: await add('2030-10-03 10:00-11:00', 'CANCELLED'),
    mistake: await add('2030-10-04 10:00-11:00', 'MISTAKE'),
    running: await add('2030-10-10 11:00-12:00'),
    later: await add('2030-10-10 13:00-14:00'),
    next: await add('2030-10-11 10:00-11:00'),
  }
  theirs = await lecture(other.all[0], '2030-10-02 10:00-11:00')
  for (const name of ['recorded', 'cancelled', 'mistake'] as const) {
    await record(l[name], ali, a, 'PRESENT', teacher)
    await record(l[name], omar, b, 'ABSENT', teacher)
    await record(l[name], left, d, 'PRESENT', teacher)
  }
  await endEnrollment(d.enrollmentId, 'LEFT', '2030-10-05')
})

const slot = ({ day, start, end }: TestLecture) => ({ day, start, end })
const forTeacher = (shown: TestLecture, state: string) =>
  ({ id: shown.id, subject: 'فقه', semester: 'FIRST', classes: [c.name], ...slot(shown), state })
const row = (id: string, name: string, status: string | null) => ({ id, name: expect.stringMatching(`^${name} \\d+$`), className: c.name, status })

describe('the lectures of a teacher', () => {
  it('have exactly the fields of the page, in three parts', async () => {
    expect(await unchanged(() => getTeacherLectures(teacher, {}, now))).toEqual({
      teaches: true,
      today: { items: [forTeacher(l.running, 'NOT_RECORDED'), forTeacher(l.later, 'NOT_STARTED')], page: 1, pages: 1 },
      next: { items: [forTeacher(l.next, 'NOT_STARTED')], page: 1, pages: 1 },
      past: {
        items: [forTeacher(l.cancelled, 'CANCELLED'), forTeacher(l.recorded, 'RECORDED'), forTeacher(l.old, 'NOT_RECORDED')],
        page: 1, pages: 1,
      },
    })
  })

  it('are empty without an open assignment, and never from the address', async () => {
    const nobody = await user('TEACHER')
    const empty = { items: [], page: 1, pages: 1 }
    for (const query of [{}, { teacher, teacherId: teacher, offering: offeringId, past: '2' }]) {
      expect(await getTeacherLectures(nobody, query, now)).toEqual({ teaches: false, today: empty, next: empty, past: empty })
    }
  })

  it('ignore wrong page numbers', async () => {
    const first = await getTeacherLectures(teacher, {}, now)
    for (const past of ['0', '-1', 'x', '1; DROP', ['1', '2'], '99999999999', '7']) {
      expect(await getTeacherLectures(teacher, { past }, now)).toEqual(first)
    }
  })
})

describe('one lecture for its teacher', () => {
  it('has the list with exactly the fields of the form', async () => {
    expect(await unchanged(() => getTeacherLecture(teacher, l.running.id, now))).toEqual({
      lecture: forTeacher(l.running, 'NOT_RECORDED'), refused: null, rows: [row(ali, 'Ali', null), row(omar, 'Omar', null)],
    })
  })

  it('has a student who left later, without a sign of it', async () => {
    const view = await getTeacherLecture(teacher, l.recorded.id, now)
    expect(view).toEqual({
      lecture: forTeacher(l.recorded, 'RECORDED'), refused: 'lectures.dayEnded',
      rows: [row(ali, 'Ali', 'PRESENT'), row(left, 'Left', 'PRESENT'), row(omar, 'Omar', 'ABSENT')],
    })
    for (const hidden of ['listed', 'shown', 'savedBy', 'enrollmentId', 'membershipId', 'Teacher']) {
      expect(JSON.stringify(view)).not.toContain(hidden)
    }
  })

  it('has the list before the start with the reason why nothing can be recorded', async () => {
    expect(await getTeacherLecture(teacher, l.later.id, now)).toMatchObject({ refused: 'lectures.notStarted', rows: { length: 2 } })
  })

  it('has no attendance while it is cancelled', async () => {
    expect(await getTeacherLecture(teacher, l.cancelled.id, now)).toMatchObject({ lecture: { state: 'CANCELLED' }, rows: [] })
  })

  it('is the same nothing for a wrong ID, a foreign lecture, a mistake and an ended assignment', async () => {
    for (const id of [NOBODY, 'x', '', theirs.id, l.mistake.id]) expect(await getTeacherLecture(teacher, id, now)).toBeNull()
    expect(await getTeacherLecture(stranger, l.running.id, now)).toBeNull()
    const past = await user('TEACHER')
    const { id } = await teach(offeringId, past)
    expect(await getTeacherLecture(past, l.running.id, now)).not.toBeNull()
    await db.teacherAssignment.update({ where: { id }, data: { endedOn: toColumn('2030-10-10'), endedById: past } })
    expect(await getTeacherLecture(past, l.running.id, now)).toBeNull()
  })
})

describe('an offering and one of its students for the teacher', () => {
  it('have the lectures and three numbers for each student', async () => {
    const view = await unchanged(() => getTeacherOfferingLectures(teacher, offeringId, [ali, omar], {}, now))
    expect(view!.counts).toEqual({
      [ali]: { present: 1, late: 0, absent: 0, notRecorded: 2 }, [omar]: { present: 0, late: 0, absent: 1, notRecorded: 2 },
    })
    expect(view!.lectures).toEqual({
      items: [
        forTeacher(l.next, 'NOT_STARTED'), forTeacher(l.later, 'NOT_STARTED'), forTeacher(l.running, 'NOT_RECORDED'),
        forTeacher(l.cancelled, 'CANCELLED'), forTeacher(l.recorded, 'RECORDED'), forTeacher(l.old, 'NOT_RECORDED'),
      ],
      page: 1, pages: 1,
    })
    // A student without any started lecture, and one of another offering
    expect((await getTeacherOfferingLectures(teacher, offeringId, [foreign], {}, now))!.counts)
      .toEqual({ [foreign]: { present: 0, late: 0, absent: 0, notRecorded: 0 } })
  })

  it('have the status of the student in each started lecture, and no other data', async () => {
    expect(await unchanged(() => getTeacherStudent(teacher, offeringId, omar, {}, now))).toEqual({
      name: expect.stringMatching(/^Omar \d+$/), className: c.name, subject: 'فقه', semester: 'FIRST',
      counts: { present: 0, late: 0, absent: 1, notRecorded: 2 },
      lectures: {
        items: [
          { ...slot(l.running), status: null }, { ...slot(l.recorded), status: 'ABSENT' }, { ...slot(l.old), status: null },
        ],
        page: 1, pages: 1,
      },
    })
  })

  it('are the same nothing for a foreign offering, a wrong ID and a student who left', async () => {
    for (const id of [NOBODY, 'x', other.all[0]]) {
      expect(await getTeacherOfferingLectures(teacher, id, [ali, foreign], {}, now)).toBeNull()
      expect(await getTeacherStudent(teacher, id, foreign, {}, now)).toBeNull()
    }
    for (const id of [NOBODY, 'x', foreign, left]) expect(await getTeacherStudent(teacher, offeringId, id, {}, now)).toBeNull()
    expect(await getTeacherStudent(stranger, offeringId, ali, {}, now)).toBeNull()
    // And for a teacher whose assignment ended
    const former = await user('TEACHER')
    const { id } = await teach(offeringId, former)
    await db.teacherAssignment.update({ where: { id }, data: { endedOn: new Date('2030-10-01'), endedById: teacher } })
    expect(await getTeacherOfferingLectures(former, offeringId, [ali], {}, now)).toBeNull()
    expect((await getTeacherLectures(former, {}, now)).teaches).toBe(false)
  })
})

describe('what a student sees', () => {
  const subject = () => ({ subject: 'فقه', semester: 'FIRST', className: c.name, year: '2030-2031' })
  const coming = (shown: TestLecture, status: string | null = null) => ({ ...slot(shown), cancelled: false, status, ...subject() })

  it('has exactly the fields of the next lectures', async () => {
    expect(await unchanged(() => getStudentLectures(ali, {}, now))).toEqual({
      items: [coming(l.running), coming(l.later), coming(l.next)], page: 1, pages: 1, today: '2030-10-10',
    })
  })

  it('has exactly the fields of the attendance record, by subject', async () => {
    const view = await unchanged(() => getStudentAttendance(ali, {}, now))
    expect(view).toEqual({
      items: [{
        ...subject(), present: 1, late: 0, absent: 0,
        lectures: [
          { ...slot(l.cancelled), cancelled: true, status: null },
          { ...slot(l.recorded), cancelled: false, status: 'PRESENT' },
          { ...slot(l.old), cancelled: false, status: null },
        ],
      }],
      page: 1, pages: 1,
    })
  })

  it('has no ID, no name of others, no state and no number of students', async () => {
    const text = JSON.stringify([await getStudentLectures(ali, {}, now), await getStudentAttendance(ali, {}, now)])
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
    for (const word of ['Omar', 'Left', 'Foreign', 'Teacher', 'Stranger', 'RECORDED', 'NOT_STARTED', 'PARTLY', 'state', 'total', 'saved']) {
      expect(text).not.toContain(word)
    }
    expect(findSecrets(text)).toEqual([])
  })

  it('comes only from the session: a foreign class, offering or student in the address gives no foreign data', async () => {
    const empty = { items: [], page: 1, pages: 1 }
    for (const query of [{ class: other.id }, { offering: other.all[0] }, { class: NOBODY }, { class: c.id, offering: other.all[0] }]) {
      expect(await getStudentAttendance(ali, query, now)).toEqual(empty)
    }
    const own = await getStudentAttendance(ali, {}, now)
    for (const query of [{ student: foreign, studentId: foreign }, { class: 'x' }, { offering: `${other.all[0]}'` }, { page: '9' }]) {
      expect(await getStudentAttendance(ali, query, now)).toEqual(own)
    }
    expect(await getStudentAttendance(ali, { class: c.id, offering: offeringId }, now)).toEqual(own)
    expect(await getStudentLectures(foreign, { student: ali }, now)).toEqual({ ...empty, today: '2030-10-10' })
  })

  it('has a corrected status from the next request, without who changed it', async () => {
    const actor = { id: teacher, role: 'TEACHER' } as const
    const status = async () => (await getStudentLectures(ali, {}, now)).items[0].status
    await save(l.running, actor, [mark(ali, 'ABSENT')], { when: '2030-10-10T08:30:00Z' })
    expect(await status()).toBe('ABSENT')
    await save(l.running, actor, [mark(ali, 'PRESENT', 'ABSENT')], { when: '2030-10-10T08:31:00Z' })
    expect(await status()).toBe('PRESENT')
  })

  it('repeats the title and the totals of a subject on the next page', async () => {
    const k = await klass(await year(2032), 1, ['صرف@1', 'خط@1'])
    const s = await user('STUDENT')
    await member(s, k, k.all, '2032-09-01')
    for (let i = 1; i <= 21; i++) {
      await lecture(k.o['خط@1'], `2032-09-${String(i).padStart(2, '0')} 10:00-11:00`, { created: '2032-09-01' })
    }
    await lecture(k.o['صرف@1'], '2032-09-05 10:00-11:00', { created: '2032-09-01' })
    const at = hebronNow(new Date('2032-12-01T08:00:00Z'))
    const pages = [await getStudentAttendance(s, {}, at), await getStudentAttendance(s, { page: '2' }, at)]
    expect(pages.map(({ items, page, pages: count }) => [items.map((i) => [i.subject, i.lectures.length]), page, count])).toEqual([
      [[['خط', 20]], 1, 2], [[['خط', 1], ['صرف', 1]], 2, 2],
    ])
  })
})
