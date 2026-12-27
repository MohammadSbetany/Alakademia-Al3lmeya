import { beforeAll, describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import { addClassSubject, assignTeacher, type Outcome } from '@/lib/academics'
import type { Now } from '@/lib/academics/calendar'
import { clashWarnings, type Taken } from '@/lib/academics/lecture-clashes'
import { db } from '@/lib/db'
import { at, codes, confirm, entriesOf, klass, member, subject, unchanged, user, year } from '../academics/world'
import { lecture, teach } from './world'

const START = '2030-09-01'
const TODAY = '2030-10-07' // at() works at 12:00 in Hebron
const NOW: Now = { day: TODAY, time: '12:00' }

let admin: string
let y: string
beforeAll(async () => {
  admin = await user('ADMIN')
  y = await year(2030)
})

/** One new offering for each subject */
const offerings = async (...names: string[]) => (await klass(y, 1, names.map((name) => `${name}@1`))).all
const W24 = (name: string, other: string, count: number) => ({ code: 'W24', params: { subject: name, other, count } })
const clashesOf = async (person: Taken) => (await clashWarnings(db, [person], NOW))[0]

describe('clashWarnings', () => {
  it('counts the lectures of the new offering that overlap another one', async () => {
    const [mine, other, free] = await offerings('أ', 'ب', 'ت')
    await lecture(mine, '2030-10-14 10:00-12:00') // Meets two lectures, and is counted once
    await lecture(other, '2030-10-14 09:00-10:30')
    await lecture(other, '2030-10-14 11:00-12:30')
    await lecture(mine, '2030-10-21 10:00-12:00')
    await lecture(other, '2030-10-21 11:59-13:00')
    await lecture(free, '2030-10-14 12:00-13:00') // Only touches it
    expect(await clashesOf({ touched: [mine], others: [other, free] })).toEqual([W24('أ', 'ب', 2)])
    expect(await clashesOf({ touched: [mine], others: [free] })).toEqual([])
    expect(await clashesOf({ touched: [], others: [mine, other] })).toEqual([])
  })

  it('leaves out lectures that have ended, are cancelled or were a mistake', async () => {
    const [mine, other] = await offerings('ث', 'ج')
    const pair = async (text: string, status?: 'CANCELLED' | 'MISTAKE') => {
      await lecture(mine, text)
      await lecture(other, text, { status })
    }
    await pair('2030-10-06 10:00-11:00')
    await pair(`${TODAY} 11:00-12:00`) // Ends in this minute
    await pair('2030-10-14 10:00-11:00', 'CANCELLED')
    await pair('2030-10-15 10:00-11:00', 'MISTAKE')
    await lecture(mine, '2030-10-16 10:00-11:00', { status: 'CANCELLED' })
    await lecture(other, '2030-10-16 10:00-11:00')
    expect(await clashesOf({ touched: [mine], others: [other] })).toEqual([])
    await pair(`${TODAY} 11:30-12:01`) // Still runs
    expect(await clashesOf({ touched: [mine], others: [other] })).toEqual([W24('ث', 'ج', 1)])
  })

  it('names two new offerings that clash once, and a subject with two offerings once', async () => {
    const [first, second, third] = await offerings('ح', 'خ', 'د')
    const [twin] = await offerings('د')
    for (const id of [first, second]) await lecture(id, '2030-10-14 10:00-11:00')
    expect(await clashesOf({ touched: [first, second], others: [] })).toEqual([W24('ح', 'خ', 1)])
    expect(await clashesOf({ touched: [second, first], others: [first] })).toEqual([W24('خ', 'ح', 1)])

    await lecture(first, '2030-10-15 10:00-11:00')
    for (const day of ['14', '15']) await lecture(third, `2030-10-${day} 10:00-11:00`)
    await lecture(twin, '2030-10-15 10:30-11:30')
    expect(await clashesOf({ touched: [first], others: [third, twin] })).toEqual([W24('ح', 'د', 2)])
  })

  it('asks the database once for 100 people, and gives each one only their own', async () => {
    const [mine, other, third] = await offerings('ذ', 'ر', 'ز')
    for (const id of [mine, other, third]) await lecture(id, '2030-10-14 10:00-11:00')
    let queries = 0
    const counting = {
      $queryRaw: (...query: Parameters<typeof db.$queryRaw>) => {
        queries += 1
        return db.$queryRaw(...query)
      },
    } as unknown as Prisma.TransactionClient
    const kinds = [[other], [third], []]
    const people = Array.from({ length: 100 }, (_, i) => ({ touched: [mine], others: kinds[i % 3] }))
    const found = await clashWarnings(counting, people, NOW)
    expect(queries).toBe(1)
    expect(found).toHaveLength(100)
    expect(found.slice(0, 3)).toEqual([[W24('ذ', 'ر', 1)], [W24('ذ', 'ز', 1)], []])
  })
})

const byPerson = (outcome: Outcome<unknown>) =>
  !outcome.success && 'warnings' in outcome
    ? Object.fromEntries(outcome.warnings.map((g) => [g.student?.id ?? '', g.warnings]))
    : codes(outcome)

it('addClassSubject shows W24 under the name of each student, with the other warnings', async () => {
  const c = await klass(y, 1, ['س@1'])
  const [offeringId] = await offerings('ش')
  for (const id of [c.all[0], offeringId]) await lecture(id, '2030-10-14 10:00-11:00')
  const [clashing, inactive, free] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
  for (const id of [clashing, inactive]) await member(id, c, c.all, START)
  await member(free, c, [], START)
  await db.user.update({ where: { id: inactive }, data: { deactivatedAt: new Date() } })

  const subjectId = await subject('ش')
  const run = (confirmed: string[]) => addClassSubject(at(admin, TODAY), {
    classId: c.id, subjectId, semester: 'FIRST', offeringId, studentIds: [clashing, inactive, free], confirmed,
  })
  const w24 = W24('ش', 'س', 1)
  const expected = { [clashing]: [w24], [inactive]: [{ code: 'W9', params: {} }, w24] }
  expect(byPerson(await unchanged(() => run([])))).toEqual(expected)
  const { entries } = await entriesOf(() => confirm('W24 W24 W9', run))
  const saved = entries as { details: { studentId?: string; warnings: unknown } }[]
  expect(Object.fromEntries(saved.map(({ details }) => [details.studentId ?? '', details.warnings]))).toEqual({
    '': [], ...expected, [free]: [],
  })
  expect(await db.enrollment.count({ where: { offeringId } })).toBe(3)
})

it('assignTeacher shows W24 for the open assignments of the teacher, with W9', async () => {
  const [mine, other, before] = await offerings('ص', 'ض', 'ط')
  for (const id of [mine, other, before]) await lecture(id, '2030-10-14 10:00-11:00')
  const teacherId = await user('TEACHER')
  await teach(other, teacherId)
  const { id } = await teach(before, teacherId)
  await db.teacherAssignment.update({ where: { id }, data: { endedOn: new Date('2030-09-20'), endedById: admin } })
  await db.user.update({ where: { id: teacherId }, data: { deactivatedAt: new Date() } })

  const run = (confirmed: string[]) =>
    assignTeacher(at(admin, TODAY), { offeringId: mine, teacherId, startedOn: TODAY, confirmed })
  const warnings = [{ code: 'W9', params: {} }, W24('ص', 'ض', 1)]
  expect(byPerson(await run([]))).toEqual({ '': warnings })
  const { entries } = await entriesOf(() => confirm('W24 W9', run))
  expect(entries).toMatchObject([{ action: 'teacher_assigned', details: { warnings } }])
})
