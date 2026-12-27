import { beforeAll, describe, expect, it } from 'vitest'
import { planPlacement, type Placement } from '@/lib/academics'
import { recordRecitation, recordYearResult } from '@/lib/academics/placing'
import { runChange, type Outcome } from '@/lib/academics/change'
import { placeStudentIn } from '@/lib/academics/main-membership'
import { recordYearResultIn } from '@/lib/academics/year-results'
import { db } from '@/lib/db'
import { findWaiting } from '@/lib/db/queries/academic-lists'
import {
  at, codes, entriesOf, klass, member, membershipsOf, saved, tally, unchanged, user, year, type TestClass,
} from './world'

// Results and placements as spec 8 will make them: without a user, and one student per change (1.11, 21.10 to 21.13)

const START = '2030-09-01'
const JUNE = '2031-06-10' // Before the end of semester 2
const AUGUST = '2031-08-20'

let admin: string
let [thisYear, nextYear] = ['', '']
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})

const passes = (membershipId: string, today = JUNE) =>
  runChange(at('automatic', today), (c) =>
    recordYearResultIn(c, { memberships: [{ id: membershipId }], result: 'PASSED', confirmed: [] })
  )
const placement = (membershipId: string, to: TestClass): Placement => ({
  membershipId, classId: to.id, offeringIds: to.all, singles: [],
})
const move = (membershipId: string, to: TestClass, today = AUGUST): Promise<Outcome<{ membershipId: string }>> =>
  runChange(at('automatic', today), (c) => placeStudentIn(c, { ...placement(membershipId, to), confirmed: [] }))

/** A student who passed automatically in this class */
const passedIn = async (from: TestClass) => {
  const s = await user('STUDENT')
  const { id } = await member(s, from, from.all, START)
  await saved(passes(id))
  return { s, id }
}
const waits = async (membershipId: string) =>
  (await findWaiting(db, true, { skip: 0, take: 1_000 })).some((row) => row.membershipId === membershipId)

it('records the result with W13 and places the student, today and marked in the audit entries', async () => {
  const [a, b] = [await klass(thisYear, 1, ['فقه@1', 'حديث@2']), await klass(nextYear, 2, ['نحو@1', 'صرف@2'])]
  const s = await user('STUDENT')
  const { id } = await member(s, a, a.all, START)
  const result = await entriesOf(() => saved(passes(id)))
  expect(result.entries).toMatchObject([
    { userId: null, action: 'year_result_recorded', details: { automatic: true, warnings: [{ code: 'W13' }] } },
  ])
  expect(await waits(id)).toBe(true)
  const placed = await entriesOf(() => saved(move(id, b)))
  expect(placed.entries).toEqual([
    {
      userId: null, action: 'class_student_added',
      details: {
        actionId: expect.any(String), studentId: s, classId: b.id, membershipId: placed.data.membershipId, date: AUGUST,
        enrolled: b.all, warnings: [], automatic: true,
      },
    },
  ])
  expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START} PASSED`, `${b.name} MAIN ${AUGUST}`])
  const actions = await db.studentAction.findMany({ where: { studentId: s }, orderBy: { createdAt: 'desc' }, take: 2 })
  expect(actions.map((action) => action.recordedById)).toEqual([null, null])
  expect(await waits(id)).toBe(false)
  // A second call places nobody twice
  expect(codes(await unchanged(() => move(id, b)))).toBe('academics.staleData')
})

describe('a placement that meets a warning', () => {
  const deactivate = (id: string) => db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
  type Case = { studyYear?: number; to?: () => Promise<TestClass>; prepare?: (s: string) => Promise<unknown>; today?: string }
  const cases: [string, Case][] = [
    ['W1', { to: () => klass(nextYear, 2, ['نحو@1', 'صرف@1', 'سيرة@1', 'منطق@1']) }],
    ['W4', { today: '2032-02-10', to: () => klass(nextYear, 2, ['نحو@1']) }],
    ['W8', {
      prepare: async (s) => {
        const other = await klass(nextYear, 1, ['نحو@1'])
        await member(s, other, other.all, '2031-09-01', { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
      },
      to: () => klass(nextYear, 2, ['نحو@1']),
    }],
    ['W9', { prepare: deactivate }],
    ['W10', {
      prepare: async (s) => {
        const { id } = await member(s, await klass(nextYear, 1, []), [], '2031-07-01')
        await db.classMembership.update({ where: { id }, data: { openedAt: new Date('2030-08-01') } })
      },
    }],
    ['W11', { studyYear: 2, to: () => klass(nextYear, 3, ['نحو@1']) }],
    ['W15', { to: () => klass(nextYear, 1, ['نحو@1']) }],
    ['W55', {
      today: '2031-09-20',
      prepare: async (s) => {
        const { id } = await member(s, await klass(nextYear, 1, []), [], '2031-09-01', { leftOn: '2031-10-01' })
        await db.classMembership.update({ where: { id }, data: { openedAt: new Date('2030-08-01') } })
      },
    }],
  ]

  it.each(cases)('stops for %s, and the student keeps the result and waits', async (code, options) => {
    const { studyYear = 1, to = () => klass(nextYear, 2, ['نحو@1']), prepare, today = AUGUST } = options
    const { s, id } = await passedIn(await klass(thisYear, studyYear, ['فقه@1']))
    await prepare?.(s)
    const target = await to()
    const outcome = await unchanged(() => move(id, target, today))
    expect(codes(outcome)).toBe(code)
    expect((await db.classMembership.findUniqueOrThrow({ where: { id } })).result).toBe('PASSED')
    expect(await waits(id)).toBe(true)
    // The waiting list shows the same reasons, without a change
    const planned = await unchanged(() => planPlacement(db, placement(id, target), today))
    expect(planned).toMatchObject({ groups: 'warnings' in outcome ? outcome.warnings : 'none' })
  })
})

it('goes on after the year 3 recitation is passed', async () => {
  const [a, b] = [await klass(thisYear, 2, ['فقه@1']), await klass(nextYear, 3, ['نحو@1'])]
  const { s, id } = await passedIn(a)
  const recite = (result: 'PASSED' | 'NOT_PASSED', recitedOn: string) =>
    saved(recordRecitation(at(admin, AUGUST), { id: crypto.randomUUID(), studentId: s, result, recitedOn }))
  await recite('NOT_PASSED', '2031-08-01')
  expect(codes(await unchanged(() => move(id, b)))).toBe('W11')
  await recite('PASSED', '2031-08-02')
  // Two tries at the same time, for example after the recitation and by "try again"
  expect(tally(await Promise.all([move(id, b), move(id, b)]))).toEqual({ saved: 1, 'academics.staleData': 1 })
  expect(await membershipsOf(s)).toEqual([`${a.name} MAIN ${START} PASSED`, `${b.name} MAIN ${AUGUST}`])
})

it('planPlacement names the error of a student who does not wait', async () => {
  const [a, b] = [await klass(thisYear, 1, []), await klass(nextYear, 2, [])]
  const s = await user('STUDENT')
  const { id } = await member(s, a, [], START)
  expect(await planPlacement(db, placement(id, b), AUGUST)).toEqual({ error: 'academics.staleData' })
  await saved(recordYearResult(at(admin, AUGUST), { memberships: [{ id }], result: 'PASSED', confirmed: [] }))
  expect(await planPlacement(db, placement(id, b), AUGUST)).toMatchObject({ groups: [], plan: { student: { id: s } } })
})
