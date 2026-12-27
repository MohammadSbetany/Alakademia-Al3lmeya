import { expect, it, beforeAll } from 'vitest'
import { db } from '@/lib/db'
import { addStudents, transferStudent } from '@/lib/academics/main-membership'
import { endMembership, markAddedByMistake, undoMembership } from '@/lib/academics/corrections'
import { enrollInSubject } from '@/lib/academics/single-subjects'
import { at, confirm, klass, main, user, year } from './world'
import { lecture, list, mark, onList, save, teach } from './lecture-world'

let admin: string, teacher: string, y: string
beforeAll(async () => { admin = await user('ADMIN'); teacher = await user('TEACHER'); y = await year(2030) })
const add = (s: string, c: { id: string; all: string[] }, day: string, codes = 'saved') =>
  confirm(codes, (confirmed) => addStudents(at(admin, day), { classId: c.id, studentIds: [s], offeringIds: c.all, startedOn: day, confirmed }))
const transfer = async (s: string, from: string, to: { id: string; all: string[] }, date: string, on = date, codes = 'saved') =>
  confirm(codes, async (confirmed) => transferStudent(at(admin, on), { membershipId: (await main(s, from)).id, classId: to.id, offeringIds: to.all, date, confirmed }))
const leave = async (s: string, c: string, day: string) => confirm('saved', async () =>
  endMembership(at(admin, day), { membershipId: (await main(s, c)).id, kind: 'LEFT', reason: 'x', endedOn: day }))
const undo = async (s: string, c: string, day: string, codes = 'saved') =>
  confirm(codes, async (confirmed) => undoMembership(at(admin, day), { membershipId: (await main(s, c)).id, confirmed }))
const mistake = async (s: string, c: string, day: string, codes = 'saved') =>
  confirm(codes, async (confirmed) => markAddedByMistake(at(admin, day), { membershipId: (await main(s, c)).id, confirmed }))
const days = async (o: string, ...all: string[]) => Promise.all(all.map((d) => lecture(o, `2030-${d} 10:00-11:00`)))

it('5.1 to 5.3: start day, last day, after leaving, after the semester', async () => {
  const c = await klass(y, 1, ['a@1']), s = await user('STUDENT')
  const l = await days(c.o['a@1'], '09-30', '10-01', '10-20', '10-21')
  const late = await lecture(c.o['a@1'], '2031-05-01 10:00-11:00')
  await add(s, c, '2030-10-01')
  const seen = async () => Promise.all([...l, late].map(async (x) => (await onList(x.id, s)) !== null))
  expect(await seen()).toEqual([false, true, true, true, true])
  await leave(s, c.id, '2030-10-20')
  expect(await seen()).toEqual([false, true, true, false, false])
  await undo(s, c.id, '2030-10-25') // 5.9
  expect(await seen()).toEqual([false, true, true, true, true])
})

it('5.2, 5.5: a moved enrollment, before, on and after the transfer date, with undo and mistake', async () => {
  const a = await klass(y, 1, ['b@1']), o = a.o['b@1'], b = await klass(y, 1, ['b@1'], { 'b@1': o })
  const s = await user('STUDENT')
  const l = await days(o, '10-09', '10-10', '10-11', '10-12', '10-15')
  const classes = async () => Promise.all(l.map(async (x) => ({ [a.id]: 'A', [b.id]: 'B' })[(await onList(x.id, s)) ?? ''] ?? '-'))
  await add(s, a, '2030-09-01')
  await transfer(s, a.id, b, '2030-10-10')
  expect((await classes()).join('')).toBe('ABBBB')
  await undo(s, a.id, '2030-10-12', 'W10')
  expect((await classes()).join('')).toBe('ABBAA')
  await mistake(s, b.id, '2030-10-12')
  expect((await classes()).join('')).toBe('AAAAA') // The enrollment continued, so there is no gap
  // Only marked, without an undo: the time in A stays
  await transfer(s, a.id, b, '2030-10-13', '2030-10-14')
  expect((await classes()).join('')).toBe('AAAAB')
  await mistake(s, b.id, '2030-10-16').catch(() => null)
  const open = await db.classMembership.findFirstOrThrow({ where: { studentId: s, classId: b.id, mistakeActionId: null } }).catch(() => null)
  expect(open).toBe(null)
  expect((await classes()).join('')).toBe('AAAA-')
})

it('5.2: a transfer to another offering of the same subject, saved late', async () => {
  const a = await klass(y, 1, ['c@1']), b = await klass(y, 1, ['c@1']), s = await user('STUDENT')
  await teach(a.o['c@1'], teacher, admin)
  const l = await days(a.o['c@1'], '10-09', '10-10', '10-11'), n = await days(b.o['c@1'], '10-09', '10-10')
  await add(s, a, '2030-09-01')
  expect(await save(l[2], teacher, 'TEACHER', [mark(s, 'PRESENT')])).toMatchObject({ success: true })
  await transfer(s, a.id, b, '2030-10-10', '2030-10-20')
  expect(await Promise.all([...l, ...n].map(async (x) => (await onList(x.id, s)) !== null))).toEqual([true, false, true, false, true]) // 5.4
})

it('5.4, 5.7, 12.10: recorded attendance stays, except through a mistake', async () => {
  const c = await klass(y, 1, ['d@1']), s = await user('STUDENT'), o = c.o['d@1']
  await teach(o, teacher, admin)
  const [l1, l2] = await days(o, '10-01', '10-05')
  await add(s, c, '2030-09-01')
  await save(l1, teacher, 'TEACHER', [mark(s, 'ABSENT')])
  await mistake(s, c.id, '2030-10-06', 'W16')
  expect([await onList(l1.id, s), await onList(l2.id, s)]).toEqual([null, null])
  // On the list again through another enrollment: the old status is there
  await add(s, c, '2030-09-01')
  expect((await list(l1.id)).map((r) => [r.student_id, r.status])).toEqual([[s, 'ABSENT']])
})

it('5.8, 5.9: a deactivated account, and 5.5 twice on one day', async () => {
  const c = await klass(y, 1, ['e@1']), s = await user('STUDENT')
  const l = await days(c.o['e@1'], '10-01', '10-05', '10-06')
  await add(s, c, '2030-09-01')
  await leave(s, c.id, '2030-10-01'); await add(s, c, '2030-10-01')
  expect((await list(l[0].id)).length).toBe(1)
  const seen = async () => Promise.all(l.map(async (x) => (await onList(x.id, s)) !== null))
  await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date('2030-10-05T20:59:00Z') } }) // 23:59 in Hebron
  expect(await seen()).toEqual([true, true, false])
  await db.user.update({ where: { id: s }, data: { deactivatedAt: null } })
  expect(await seen()).toEqual([true, true, true])
})

it('5.6: a single subject', async () => {
  const c = await klass(y, 2, ['f@1']), s = await user('STUDENT')
  const [l] = await days(c.o['f@1'], '10-05')
  await confirm('saved', (confirmed) => enrollInSubject(at(admin, '2030-10-05'), { studentId: s, offeringId: c.o['f@1'], classId: c.id, countedStudyYear: 1, confirmed }))
  expect(await onList(l.id, s)).toBe(c.id)
})

it('5.2: a transfer saved last but with an earlier date wins', async () => {
  const a = await klass(y, 1, ['g@1']), o = a.o['g@1']
  const b = await klass(y, 1, ['g@1'], { 'g@1': o }), c = await klass(y, 1, ['g@1'], { 'g@1': o }), s = await user('STUDENT')
  const l = await days(o, '11-04', '11-05', '11-10', '11-12')
  await add(s, a, '2030-09-01')
  await transfer(s, a.id, b, '2030-11-10')
  await undo(s, a.id, '2030-11-12', 'W10')
  await transfer(s, a.id, c, '2030-11-05', '2030-11-20')
  expect(await Promise.all(l.map((x) => onList(x.id, s)))).toEqual([a.id, c.id, c.id, c.id])
})
