import { beforeAll, expect, it } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { addStudents, transferStudent } from '@/lib/academics/main-membership'
import { endMembership, markAddedByMistake } from '@/lib/academics/corrections'
import { hebronNow } from '@/lib/academics/calendar'
import {
  all, attendanceForAdmin, countMissing, countsByStudent, lecturePage, missingWhere, savedValues, studentInOffering,
  studentLectures, taughtBy, type LectureState,
} from '@/lib/db/queries/lecture-pages'
import { closeLectures } from '@/lib/lectures/lectures'
import { at, confirm, klass, main, user, year } from './world'
import { lecture, mark, save, teach } from './lecture-world'

let admin: string, teacher: string, other: string, y: string
beforeAll(async () => { admin = await user('ADMIN'); teacher = await user('TEACHER'); other = await user('TEACHER'); y = await year(2030) })
const now = hebronNow(new Date('2030-10-10T08:30:00Z')) // 11:30, summer time
const add = (s: string[], c: { id: string; all: string[] }, day: string) =>
  confirm('saved', (confirmed) => addStudents(at(admin, day), { classId: c.id, studentIds: s, offeringIds: c.all, startedOn: day, confirmed }))
const close = (l: Awaited<ReturnType<typeof lecture>>, status: 'CANCELLED' | 'MISTAKE', codes = 'saved') =>
  confirm(codes, (confirmed) => closeLectures(at(admin, '2030-10-10'), { lectures: [l], status, confirmed }))

it('8.1 to 8.4, 9.1, 9.2: states, sections, missing, totals', async () => {
  const c = await klass(y, 1, ['p@1']), o = c.o['p@1'], empty = (await klass(y, 1, ['q@1'])).o['q@1']
  const s = [await user('STUDENT'), await user('STUDENT')]
  await add(s, c, '2030-09-01'); await teach(o, teacher, admin); await teach(empty, teacher, admin)
  const l: Record<string, Awaited<ReturnType<typeof lecture>>> = {}
  for (const [name, slot] of [['none', '2030-10-01 10:00-11:00'], ['partly', '2030-10-02 10:00-11:00'], ['done', '2030-10-03 10:00-11:00'],
    ['cancelled', '2030-10-04 10:00-11:00'], ['mistake', '2030-10-05 10:00-11:00'], ['running', '2030-10-10 11:00-12:00'],
    ['later', '2030-10-10 11:31-12:00'], ['ended', '2030-10-10 10:00-11:30'], ['next', '2030-10-11 10:00-11:00'], ['far', '2031-03-01 10:00-11:00']] as const) l[name] = await lecture(o, slot)
  l.empty = await lecture(empty, '2030-10-06 10:00-11:00')
  await save(l.partly, teacher, 'TEACHER', [mark(s[0], 'PRESENT')])
  await save(l.done, teacher, 'TEACHER', [mark(s[0], 'PRESENT'), mark(s[1], 'ABSENT')])
  await save(l.cancelled, teacher, 'TEACHER', [mark(s[0], 'ABSENT')])
  await save(l.mistake, teacher, 'TEACHER', [mark(s[0], 'ABSENT')])
  await close(l.cancelled, 'CANCELLED', 'W25'); await close(l.mistake, 'MISTAKE', 'W25')
  const names = (items: { id: string }[]) => items.map((i) => Object.entries(l).find(([, x]) => x.id === i.id)![0])
  const page = await lecturePage(db, { where: Prisma.sql`true`, order: 'ASC', page: 1 }, now)
  expect(Object.fromEntries(page.items.map((i) => [names([i])[0], i.state]))).toEqual({
    none: 'NOT_RECORDED', partly: 'PARTLY', done: 'RECORDED', cancelled: 'CANCELLED', mistake: 'MISTAKE', running: 'NOT_RECORDED',
    later: 'NOT_STARTED', ended: 'NOT_RECORDED', next: 'NOT_STARTED', far: 'NOT_STARTED', empty: 'NO_STUDENTS',
  })
  expect(page.total).toBe(11)
  expect(names(page.items.filter((i) => i.outside))).toEqual(['far'])
  expect(page.items[0]).toMatchObject({ classes: [c.name], semester: 'FIRST', subject: 'p' })
  // The filter by state gives the same answer
  for (const state of ['NOT_RECORDED', 'PARTLY', 'RECORDED', 'NO_STUDENTS', 'NOT_STARTED', 'CANCELLED', 'MISTAKE'] as LectureState[]) {
    const only = await lecturePage(db, { where: Prisma.sql`true`, states: [state], order: 'ASC', page: 1 }, now)
    expect(names(only.items)).toEqual(names(page.items.filter((i) => i.state === state)))
    expect(only.total).toBe(only.items.length)
  }
  // 8.3
  const missing = await lecturePage(db, { where: missingWhere(now), states: ['NOT_RECORDED', 'PARTLY'], order: 'DESC', page: 1 }, now)
  expect(names(missing.items)).toEqual(['ended', 'partly', 'none'])
  expect(await countMissing(db, now)).toBe(3)
  // 9.1, 11.5
  const mine = await lecturePage(db, { where: taughtBy(teacher), order: 'DESC', page: 1 }, now)
  expect(names(mine.items)).not.toContain('mistake')
  expect(mine.total).toBe(10)
  expect((await lecturePage(db, { where: taughtBy(other), order: 'DESC', page: 1 }, now)).total).toBe(0)
  // 8.5, 9.5: started and not cancelled
  expect((await countsByStudent(db, o, s, now)).sort((a, b) => s.indexOf(a.studentId) - s.indexOf(b.studentId))).toEqual([
    { studentId: s[0], present: 2, absent: 0, notRecorded: 3 }, { studentId: s[1], present: 0, absent: 1, notRecorded: 4 },
  ])
  expect(names(await studentInOffering(db, o, s[1], 1, now))).toEqual(['running', 'ended', 'done', 'partly', 'none'])
  // Pages of 20
  for (let i = 0; i < 15; i++) await lecture(o, `2030-11-${10 + i} 10:00-11:00`)
  const second = await lecturePage(db, { where: all([taughtBy(teacher), Prisma.sql`l.offering_id = ${o}::uuid`]), order: 'ASC', page: 2 }, now)
  expect([second.total, second.items.length]).toEqual([24, 4])
})

it('Requirement 10, 8.6, 8.7: the student, and what only admin sees', async () => {
  const a = await klass(y, 2, ['r@1']), b = await klass(y, 2, ['r@1']), s = await user('STUDENT'), x = await user('STUDENT')
  await add([s, x], a, '2030-09-01')
  await teach(a.o['r@1'], teacher, admin)
  const [l1, l2, l3] = [await lecture(a.o['r@1'], '2030-09-10 10:00-11:00'), await lecture(a.o['r@1'], '2030-09-20 10:00-11:00'), await lecture(a.o['r@1'], '2030-10-10 11:00-12:00')]
  const late = await lecture(a.o['r@1'], '2030-09-11 10:00-11:00', '2030-10-02') // Added to the site after the student moved
  await save(l1, teacher, 'TEACHER', [mark(s, 'PRESENT'), mark(x, 'ABSENT')])
  await save(l1, admin, 'ADMIN', [mark(s, 'ABSENT', 'PRESENT')], { when: '2030-09-12T08:00:00Z' })
  await save(late, admin, 'ADMIN', [mark(x, 'PRESENT')], { when: '2030-10-02T08:00:00Z' })
  await confirm('saved', async (confirmed) => transferStudent(at(admin, '2030-10-01'),
    { membershipId: (await main(s, a.id)).id, classId: b.id, offeringIds: b.all, date: '2030-10-01', confirmed }))
  const n1 = await lecture(b.o['r@1'], '2030-10-05 10:00-11:00'), n2 = await lecture(b.o['r@1'], '2030-10-12 10:00-11:00')
  await close(n2, 'CANCELLED')
  const ended = await studentLectures(db, s, { part: 'ENDED', page: 1 }, now)
  expect(ended.map((r) => [r.id, r.className, r.attendance, r.present, r.absent]).sort()).toEqual([
    [n1.id, b.name, null, 0, 0], [l2.id, a.name, null, 0, 1], [l1.id, a.name, 'ABSENT', 0, 1]].sort()) // 5.11, not `late`
  expect((await studentLectures(db, s, { part: 'NEXT', page: 1 }, now)).map((r) => [r.id, r.cancelled])).toEqual([[n2.id, true]])
  expect((await studentLectures(db, x, { part: 'NEXT', page: 1 }, now)).map((r) => r.id)).toEqual([l3.id])
  expect(await studentLectures(db, s, { part: 'ENDED', page: 1, classId: a.id, offeringId: a.o['r@1'] }, now)).toHaveLength(2)
  expect(await studentLectures(db, s, { part: 'ENDED', page: 1, classId: b.id, offeringId: a.o['r@1'] }, now)).toHaveLength(0)
  expect((await savedValues(db, l1.id)).filter((v) => v.studentId === s).map((v) => [v.status, v.savedBy.slice(0, 5)])).toEqual([['ABSENT', 'ADMIN'], ['PRESENT', 'TEACH']])
  // 5.7: marked as a mistake
  const before = (await attendanceForAdmin(db, x, now)).length
  await confirm('W16', async (confirmed) => markAddedByMistake(at(admin, '2030-10-10'), { membershipId: (await main(x, a.id)).id, confirmed }))
  expect(await studentLectures(db, x, { part: 'ENDED', page: 1 }, now)).toEqual([])
  const hidden = await attendanceForAdmin(db, x, now)
  expect(before).toBe(4)
  expect(hidden.map((r) => [r.lectureId, r.attendance, r.mistake])).toEqual([[late.id, 'PRESENT', true], [l1.id, 'ABSENT', true]])
  void endMembership
})
