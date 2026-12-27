import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { hebronNow, toColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import {
  allOf, countMissing, endedLectures, LECTURE_STATES, lecturePage, lecturesWith, MISSING, SECTIONS, taughtBy,
  type LectureFilter, type LectureState,
} from '@/lib/db/queries/lecture-pages'
import { klass, member, unchanged, user, year, type TestClass } from '../academics/world'
import { lecture, onDays, record, teach, type TestLecture } from './world'

const START = '2030-09-01'
const now = hebronNow(new Date('2030-10-10T08:30:00Z')) // 11:30 in Hebron

let teacher: string
let other: string
let y: string
let c: TestClass
let quiet: TestClass // Without students
let lectures: Record<string, TestLecture>

beforeAll(async () => {
  teacher = await user('TEACHER')
  other = await user('TEACHER')
  y = await year(2030)
  c = await klass(y, 1, ['فقه@1'])
  quiet = await klass(y, 2, ['نحو@1'])
  await teach(c.all[0], teacher)
  await teach(quiet.all[0], other)
  const students = [await user('STUDENT'), await user('STUDENT')]
  const members = [await member(students[0], c, c.all, START), await member(students[1], c, c.all, START)]
  const add = (slot: string, options = {}) => lecture(c.all[0], slot, options)
  lectures = {
    none: await add('2030-10-01 10:00-11:00'),
    partly: await add('2030-10-02 10:00-11:00'),
    done: await add('2030-10-03 10:00-11:00'),
    cancelled: await add('2030-10-04 10:00-11:00', { status: 'CANCELLED' }),
    mistake: await add('2030-10-05 10:00-11:00', { status: 'MISTAKE' }),
    empty: await lecture(quiet.all[0], '2030-10-06 10:00-11:00'),
    ended: await add('2030-10-10 10:00-11:30'),
    running: await add('2030-10-10 11:30-12:00'),
    later: await add('2030-10-10 11:31-12:00'),
    next: await add('2030-10-11 10:00-11:00'),
    outside: await add('2031-03-01 10:00-11:00'),
  }
  const mark = (l: TestLecture, i: number, status: 'PRESENT' | 'ABSENT') =>
    record(l, students[i], { membershipId: members[i].id, enrollmentId: members[i].enrollments[c.all[0]] }, status, teacher)
  await mark(lectures.partly, 0, 'ABSENT')
  for (const name of ['done', 'cancelled', 'mistake']) {
    await mark(lectures[name], 0, 'PRESENT')
    await mark(lectures[name], 1, 'ABSENT')
  }
})

const names = (items: { id: string }[]) =>
  items.map(({ id }) => Object.keys(lectures).find((name) => lectures[name].id === id))
/** Only the lectures of beforeAll. Other tests add lectures to other offerings */
const ours = () => lecturesWith({ from: '2030-10-01', to: '2031-03-01' })
const find = (where: Prisma.Sql, { states, order = 'ASC', page = 1 }: { states?: LectureState[]; order?: 'ASC' | 'DESC'; page?: number } = {}) =>
  lecturePage(db, { where, states, order, page }, now)

describe('the state of a lecture', () => {
  const STATES: Record<string, LectureState> = {
    none: 'NOT_RECORDED', partly: 'PARTLY', done: 'RECORDED', cancelled: 'CANCELLED', mistake: 'MISTAKE', empty: 'NO_STUDENTS',
    ended: 'NOT_RECORDED', running: 'NOT_RECORDED', later: 'NOT_STARTED', next: 'NOT_STARTED', outside: 'NOT_STARTED',
  }

  it('is one of the seven of 8.2', async () => {
    const { items, total } = await unchanged(() => find(ours()))
    expect(Object.fromEntries(items.map((item) => [names([item])[0], item.state]))).toEqual(STATES)
    expect(total).toBe(11)
  })

  it.each(LECTURE_STATES)('is found by the filter: %s', async (state) => {
    const { items, total } = await find(ours(), { states: [state] })
    expect(names(items)).toEqual(Object.keys(STATES).filter((name) => STATES[name] === state))
    expect(total).toBe(items.length)
    expect(items.every((item) => item.state === state)).toBe(true)
  })

  it('goes back to "partly" when a new student is on the list', async () => {
    const k = await klass(y, 1, ['لغة@1'])
    const [l] = await onDays(k.all[0], '2030-09-20')
    const add = async () => {
      const student = await user('STUDENT')
      const { id, enrollments } = await member(student, k, k.all, START)
      return () => record(l, student, { membershipId: id, enrollmentId: enrollments[k.all[0]] }, 'PRESENT', teacher)
    }
    const state = async () => (await find(lecturesWith({ id: l.id }))).items[0].state
    expect(await state()).toBe('NO_STUDENTS')
    await (await add())()
    expect(await state()).toBe('RECORDED')
    await add()
    expect(await state()).toBe('PARTLY')
  })
})

describe('what is shown of a lecture', () => {
  it('has the subject, classes and teachers of now', async () => {
    const shared = await klass(y, 1, ['فقه@1'], { 'فقه@1': c.all[0] })
    const removed = await klass(y, 1, ['فقه@1'], { 'فقه@1': c.all[0] })
    await db.classSubject.updateMany({ where: { classId: removed.id }, data: { removedAt: new Date() } })
    const [item] = (await find(lecturesWith({ id: lectures.done.id }))).items
    expect(item).toEqual({
      id: lectures.done.id, offeringId: c.all[0], status: 'SCHEDULED', day: '2030-10-03', start: '10:00', end: '11:00',
      state: 'RECORDED', subject: 'فقه', semester: 'FIRST', outside: false,
      classes: [c.name, shared.name].sort(), teachers: [expect.stringContaining('TEACHER')],
    })
    expect((await find(lecturesWith({ classId: removed.id }))).total).toBe(0)
    expect((await find(allOf([ours(), lecturesWith({ classId: shared.id })]))).total).toBe(10)
  })

  it('has the mark "outside the semester" after a change of its dates, and no lecture changes', async () => {
    const k = await klass(await year(2040), 1, ['صرف@1', 'صرف@2'])
    const [a, b] = [await lecture(k.o['صرف@1'], '2040-09-10 10:00-11:00'), await lecture(k.o['صرف@1'], '2041-01-15 10:00-11:00')]
    const [d, e] = [await lecture(k.o['صرف@2'], '2041-02-01 10:00-11:00'), await lecture(k.o['صرف@2'], '2041-01-31 10:00-11:00')]
    const outside = async () => {
      const { items } = await find(lecturesWith({ classId: k.id }))
      return [a, b, d, e].map(({ id }) => items.find((item) => item.id === id)!.outside)
    }
    expect(await outside()).toEqual([false, false, false, true])
    const before = await db.lecture.findMany({ orderBy: { id: 'asc' } })
    await db.academicYear.updateMany({
      where: { startDate: toColumn('2040-09-01') }, data: { semester1Start: toColumn('2040-09-11'), semester2Start: toColumn('2041-02-02') },
    })
    expect(await outside()).toEqual([true, false, true, true])
    expect(await db.lecture.findMany({ orderBy: { id: 'asc' } })).toEqual(before)
  })
})

describe('the filters', () => {
  const total = async (filter: LectureFilter) => (await find(allOf([ours(), lecturesWith(filter)]))).total

  it('work alone', async () => {
    expect((await find(lecturesWith({ from: '2030-10-03', to: '2030-10-05' }))).items.map((i) => names([i])[0]))
      .toEqual(['done', 'cancelled', 'mistake'])
    expect(await total({ from: '2030-10-11' })).toBe(2)
    expect(await total({ to: '2030-10-01' })).toBe(1)
    expect(await total({ classId: quiet.id })).toBe(1)
    expect(await total({ subjectId: (await db.subject.findFirstOrThrow({ where: { name: 'فقه' } })).id })).toBe(10)
    expect(await total({ teacherId: other })).toBe(1)
    expect(await total({ offeringId: c.all[0] })).toBe(10)
    expect(await total({})).toBe(11)
  })

  it('work together, also with a state', async () => {
    const { id: subjectId } = await db.subject.findFirstOrThrow({ where: { name: 'فقه' } })
    const all = { from: '2030-10-02', to: '2030-10-10', classId: c.id, subjectId, teacherId: teacher }
    expect(names((await find(lecturesWith(all), { states: ['PARTLY', 'NOT_RECORDED'] })).items)).toEqual(['partly', 'ended', 'running'])
    for (const change of [{ classId: quiet.id }, { teacherId: other }, { from: '2032-01-01' }]) {
      expect(await total({ ...all, ...change })).toBe(0)
    }
  })

  it('do not find a teacher whose assignment ended', async () => {
    const k = await klass(y, 1, ['خط@1'])
    const past = await user('TEACHER')
    const { id } = await teach(k.all[0], past)
    await onDays(k.all[0], '2030-09-15')
    expect((await find(lecturesWith({ teacherId: past }))).total).toBe(1)
    expect((await find(taughtBy(past))).total).toBe(1)
    await db.teacherAssignment.update({ where: { id }, data: { endedOn: toColumn('2030-10-01'), endedById: past } })
    expect((await find(lecturesWith({ teacherId: past }))).total).toBe(0)
    expect((await find(taughtBy(past))).total).toBe(0)
  })
})

describe('pages of 20', () => {
  let mine: string
  let k: TestClass
  beforeAll(async () => {
    mine = await user('TEACHER')
    k = await klass(y, 3, ['تفسير@1'])
    await teach(k.all[0], mine)
    await member(await user('STUDENT'), k, k.all, START)
    // 45 lectures, two on each day
    for (let i = 0; i < 45; i++) await lecture(k.all[0], `2030-09-${String(1 + (i >> 1)).padStart(2, '0')} ${i % 2 ? '12' : '08'}:00-13:00`)
  })

  it.each([undefined, ['NOT_RECORDED'] as LectureState[]])('come newest first, each lecture once (states: %s)', async (states) => {
    const where = lecturesWith({ classId: k.id })
    const pages = [1, 2, 3].map((page) => find(where, { states, order: 'DESC', page }))
    const [a, b, d] = await Promise.all(pages)
    expect([a, b, d].map(({ items, total, page, pages: count }) => [items.length, total, page, count]))
      .toEqual([[20, 45, 1, 3], [20, 45, 2, 3], [5, 45, 3, 3]])
    const all = [a, b, d].flatMap(({ items }) => items)
    expect(new Set(all.map(({ id }) => id)).size).toBe(45)
    const keys = all.map(({ day, start }) => `${day} ${start}`)
    expect(keys).toEqual([...keys].sort().reverse())
    // A page after the last one, for example from an old link
    expect(await find(where, { states, order: 'DESC', page: 4 })).toEqual(d)
    expect(await find(where, { states, order: 'DESC', page: 999_999_999 })).toEqual(d)
  })

  it('are one empty page without lectures', async () => {
    for (const states of [undefined, MISSING]) {
      expect(await find(lecturesWith({ from: '2050-01-01' }), { states, page: 7 })).toEqual({ items: [], total: 0, page: 1, pages: 1 })
    }
  })

  it('have a full last page', async () => {
    const where = lecturesWith({ classId: k.id, from: '2030-09-01', to: '2030-09-10' })
    expect(await find(where, { page: 2 })).toMatchObject({ total: 20, page: 1, pages: 1, items: { length: 20 } })
  })
})

describe('missing attendance', () => {
  it('has only ended lectures that take place, newest first, and the number fits', async () => {
    const { items } = await find(allOf([ours(), endedLectures(now)]), { states: MISSING, order: 'DESC' })
    expect(names(items)).toEqual(['ended', 'partly', 'none'])
    const everywhere = await find(endedLectures(now), { states: MISSING, order: 'DESC' })
    expect(await countMissing(db, now)).toBe(everywhere.total)
    // One minute before the end of a lecture it is not missing yet
    const before = { ...now, time: '11:29' }
    expect(await countMissing(db, before)).toBe(everywhere.total - 1)
  })
})

describe('what a teacher may see', () => {
  const mine = (section: keyof typeof SECTIONS, order: 'ASC' | 'DESC') =>
    find(allOf([taughtBy(teacher), SECTIONS[section](now.day)]), { order })

  it('is today, then the next lectures from the nearest, then the past ones from the newest', async () => {
    expect(names((await mine('TODAY', 'ASC')).items)).toEqual(['ended', 'running', 'later'])
    expect(names((await mine('NEXT', 'ASC')).items)).toEqual(['next', 'outside'])
    // Not `mistake`, and not `empty` of the other teacher
    expect(names((await mine('PAST', 'DESC')).items)).toEqual(['cancelled', 'done', 'partly', 'none'])
  })

  it('never has a lecture of another offering, or a mistake, also by its ID', async () => {
    const one = async (id: string, who = teacher) => (await find(allOf([lecturesWith({ id }), taughtBy(who)]))).total
    expect(await one(lectures.done.id)).toBe(1)
    expect(await one(lectures.empty.id)).toBe(0)
    expect(await one(lectures.mistake.id)).toBe(0)
    expect(await one('00000000-0000-4000-8000-000000000000')).toBe(0)
    expect(await one(lectures.done.id, await user('TEACHER'))).toBe(0)
  })

  it('has the lectures from before the assignment', async () => {
    const late = await user('TEACHER')
    await db.teacherAssignment.create({
      data: { offeringId: c.all[0], teacherId: late, startedById: late, startedOn: toColumn('2030-10-09') },
    })
    const { items } = await find(allOf([ours(), taughtBy(late)]))
    expect(names(items)).toEqual(['none', 'partly', 'done', 'cancelled', 'ended', 'running', 'later', 'next', 'outside'])
  })
})
