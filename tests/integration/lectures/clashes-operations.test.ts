import { Client } from 'pg' // Comes with @prisma/adapter-pg. Only to count the queries
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  addStudents, endEnrollment, endMembership, enrollInSubject, placeStudent, placeStudents, planPlacement,
  replaceSubject, transferStudent, undoEnrollment, type Outcome,
} from '@/lib/academics'
import { recordYearResult, undoMembership, withdrawYearResult } from '@/lib/academics/placing'
import { runChange } from '@/lib/academics/change'
import { placeStudentIn, placeStudentsIn } from '@/lib/academics/main-membership'
import { recordYearResultIn } from '@/lib/academics/year-results'
import { db } from '@/lib/db'
import {
  at, codes, confirm, countingOf, entriesOf, fingerprints, insist, klass, member, passed, saved, user, year,
  type TestClass,
} from '../academics/world'
import { lecture } from './world'

// W24 in the operations that give a student another offering (1.6, 1.7). clashes.test.ts has the function itself

const START = '2030-09-01'
const TODAY = '2030-10-07'
const LATER = '2030-10-14'
const NEXT_YEAR = '2031-08-20'

let admin: string
let [thisYear, nextYear] = ['', '']
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})

/** One lecture of each offering, all at the same time */
const together = async (offeringIds: string[], day = LATER) => {
  for (const id of offeringIds) await lecture(id, `${day} 10:00-11:00`)
}
const W24 = (subject: string, other: string, count = 1) => ({ code: 'W24', params: { subject, other, count } })

/**
 * The first try saves nothing and shows exactly these warnings of each student in one dialog. The confirmed one is
 * saved, with the same warnings in its audit entries.
 */
async function stops<T>(
  expected: Record<string, unknown[]>,
  run: (confirmed: string[]) => Promise<Outcome<T>>
): Promise<T> {
  const first = await run([])
  if (first.success || !('warnings' in first)) throw new Error(`no warnings: ${codes(first)}`)
  expect(Object.fromEntries(first.warnings.map((g) => [g.student?.id, g.warnings]))).toEqual(expected)
  const { data, entries } = await entriesOf(() => confirm(codes(first), run))
  const details = (entries as { details: { studentId: string; warnings?: unknown[] } }[]).map((entry) => entry.details)
  for (const [studentId, warnings] of Object.entries(expected)) {
    expect(details.filter((d) => d.studentId === studentId).flatMap((d) => d.warnings ?? [])).toEqual(warnings)
  }
  return data
}

it('addStudents shows it under the name of each student', async () => {
  const c = await klass(thisYear, 1, ['أ@1', 'ب@1', 'ت@1'])
  const other = await klass(thisYear, 1, ['ث@1'])
  await together([c.o['أ@1'], c.o['ب@1'], ...other.all])
  const [plain, busy, free] = [await user('STUDENT'), await user('STUDENT'), await user('STUDENT')]
  await member(busy, other, other.all, START, { kind: 'SUBJECT_ONLY' })
  const add = (studentIds: string[], offeringIds: string[]) => (confirmed: string[]) =>
    addStudents(at(admin, TODAY), { classId: c.id, studentIds, offeringIds, startedOn: TODAY, confirmed })
  const w1 = { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['أ', 'ب', 'ت', 'ث'] } }
  await stops(
    { [plain]: [W24('أ', 'ب')], [busy]: [w1, W24('أ', 'ب'), W24('أ', 'ث'), W24('ب', 'ث')] },
    add([plain, busy], c.all)
  )
  expect(codes(await add([free], [c.o['أ@1'], c.o['ت@1']])([]))).toBe('saved')
})

it('transferStudent looks at what moves and starts, not at what ends, and dates the move with the change', async () => {
  const a = await klass(thisYear, 1, ['أ@1', 'ب@1'])
  const b = await klass(thisYear, 1, ['أ@1', 'ت@1'], { 'أ@1': a.o['أ@1'] })
  await together([...a.all, b.o['ت@1']])
  const s = await user('STUDENT')
  const { id, enrollments } = await member(s, a, a.all, START)
  const { membershipId } = await stops({ [s]: [W24('أ', 'ت')] }, (confirmed) =>
    transferStudent(at(admin, TODAY), {
      membershipId: id, classId: b.id, offeringIds: [b.o['ت@1']], date: '2030-09-20', confirmed,
    })
  )
  const move = await db.enrollmentMove.findFirstOrThrow({ where: { enrollmentId: enrollments[a.o['أ@1']] } })
  const { openedAt } = await db.classMembership.findUniqueOrThrow({ where: { id: membershipId } })
  // D10: the moment of the change, not the chosen date and not the clock of the database
  expect(move.createdAt).toEqual(openedAt)
  expect(openedAt.toISOString().slice(0, 10)).toBe(TODAY)
})

describe('a placement', () => {
  const waiting = async (from: TestClass) => {
    const s = await user('STUDENT')
    const { id } = await member(s, from, [], START)
    await passed(s, id)
    return { s, id }
  }
  /** Two subjects of the new class at the same time, and a single one of another class too */
  async function targets() {
    const from = await klass(thisYear, 1, [])
    const to = await klass(nextYear, 2, ['أ@1', 'ب@1'])
    const repeat = await klass(nextYear, 1, ['ت@1'])
    await together([...to.all, ...repeat.all], '2031-10-06')
    return { from, to, repeat }
  }

  it('by admin stops, with the single subjects', async () => {
    const { from, to, repeat } = await targets()
    const { s, id } = await waiting(from)
    const singles = [{ classId: repeat.id, offeringId: repeat.all[0], countedStudyYear: 1 as const }]
    await stops({ [s]: [W24('أ', 'ب'), W24('أ', 'ت'), W24('ب', 'ت')] }, (confirmed) =>
      placeStudent(at(admin, NEXT_YEAR), { membershipId: id, classId: to.id, offeringIds: to.all, singles, confirmed })
    )
  })

  it('of several students stops', async () => {
    const { from, to } = await targets()
    const all = [await waiting(from), await waiting(from)]
    await stops(Object.fromEntries(all.map(({ s }) => [s, [W24('أ', 'ب')]])), (confirmed) =>
      placeStudents(at(admin, NEXT_YEAR), { membershipIds: all.map(({ id }) => id), classId: to.id, confirmed })
    )
  })

  it('that is automatic goes on, and its audit entry has the warning', async () => {
    const { from, to } = await targets()
    const { s, id } = await waiting(from)
    const input = { membershipId: id, classId: to.id, offeringIds: to.all, singles: [] }
    // It is no reason to wait, so the waiting list does not name it
    expect(await planPlacement(db, input, NEXT_YEAR)).toMatchObject({ groups: [] })
    const { entries } = await entriesOf(() =>
      saved(runChange(at('automatic', NEXT_YEAR), (c) => placeStudentIn(c, { ...input, confirmed: [] })))
    )
    expect(entries).toMatchObject([
      { userId: null, details: { studentId: s, automatic: true, warnings: [W24('أ', 'ب')] } },
    ])
  })

  it('that is automatic, of several students: each audit entry has only the own warnings', async () => {
    const { from, to, repeat } = await targets()
    const [plain, busy] = [await waiting(from), await waiting(from)]
    await member(busy.s, repeat, repeat.all, '2031-09-01', { kind: 'SUBJECT_ONLY', source: 'ADMIN' })
    const placements = [plain, busy].map(({ id }) => ({ membershipId: id, classId: to.id, offeringIds: to.all, singles: [] }))
    const { entries } = await entriesOf(() => runChange(at('automatic', NEXT_YEAR), async (c) => {
      const outcomes = await placeStudentsIn(c, placements, [])
      return { success: true, data: outcomes.map(codes) }
    }))
    const details = (entries as { details: { studentId: string; warnings: unknown[] } }[]).map((entry) => entry.details)
    expect(new Map(details.map((x) => [x.studentId, x.warnings]))).toEqual(new Map([
      [plain.s, [W24('أ', 'ب')]], [busy.s, [W24('أ', 'ب'), W24('أ', 'ت'), W24('ب', 'ت')]],
    ]))
  })
})

it('an automatic result goes on, although the lectures of the student overlap', async () => {
  const c = await klass(thisYear, 1, ['أ@1', 'ب@1'])
  await together(c.all)
  const { id } = await member(await user('STUDENT'), c, c.all, START, { kind: 'SUBJECT_ONLY' })
  const set = (result: 'PASSED' | null) =>
    runChange(at('automatic', TODAY), (change) =>
      result
        ? recordYearResultIn(change, { memberships: [{ id }], result, confirmed: [] })
        : recordYearResultIn(change, { memberships: [{ id }], result, confirmed: [] })
    )
  expect([codes(await set('PASSED')), codes(await set(null))]).toEqual(['saved', 'saved'])
})

describe('single subjects', () => {
  async function busyStudent() {
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1'])
    const other = await klass(thisYear, 1, ['ت@1'])
    await together([...c.all, ...other.all])
    const s = await user('STUDENT')
    const { enrollments } = await member(s, c, c.all, START)
    return { c, other, s, enrollments }
  }
  const single = ({ id, all }: TestClass) => ({ classId: id, offeringId: all[0], countedStudyYear: 1 as const })

  it('enrollInSubject stops, but not for lectures that have ended', async () => {
    const { c, other, s } = await busyStudent()
    await stops({ [s]: [W24('ت', 'أ'), W24('ت', 'ب')] }, (confirmed) =>
      enrollInSubject(at(admin, TODAY), { studentId: s, ...single(other), confirmed })
    )
    const late = await user('STUDENT')
    await member(late, c, c.all, START)
    const run = enrollInSubject(at(admin, '2030-10-15'), { studentId: late, ...single(other), confirmed: [] })
    expect(codes(await run)).toBe('saved')
  })

  it('replaceSubject does not count the subject that ends', async () => {
    const { c, other, s, enrollments } = await busyStudent()
    await stops({ [s]: [W24('ت', 'ب')] }, (confirmed) =>
      replaceSubject(at(admin, TODAY), { enrollmentId: enrollments[c.o['أ@1']], reason: 'x', ...single(other), confirmed })
    )
  })

  it('undoEnrollment stops', async () => {
    const { c, s, enrollments } = await busyStudent()
    const enrollmentId = enrollments[c.o['ب@1']]
    const ending = { kind: 'LEFT', reason: 'x', endedOn: TODAY } as const
    await saved(endEnrollment(at(admin, TODAY), { enrollmentId, ...ending, confirmed: [] }))
    await stops({ [s]: [W24('ب', 'أ')] }, (confirmed) => undoEnrollment(at(admin, TODAY), { enrollmentId, confirmed }))
  })
})

describe('undoMembership', () => {
  it('stops for the subjects that come back, also when they clash with a subject that started since then', async () => {
    const c = await klass(thisYear, 1, ['أ@1', 'ب@1'])
    const other = await klass(thisYear, 1, ['ت@1'])
    const s = await user('STUDENT')
    const { id: membershipId } = await member(s, c, c.all, START)
    await saved(endMembership(at(admin, TODAY), { membershipId, kind: 'LEFT', reason: 'x', endedOn: TODAY }))
    await member(s, other, other.all, TODAY, { kind: 'SUBJECT_ONLY' })
    await together([c.o['أ@1'], ...other.all])
    await stops({ [s]: [W24('أ', 'ت')] }, (confirmed) => undoMembership(at(admin, TODAY), { membershipId, confirmed }))
  })

  it('of a transfer looks at what moves back, and not at what the transfer started', async () => {
    const a = await klass(thisYear, 1, ['أ@1', 'ب@1'])
    const b = await klass(thisYear, 1, ['أ@1', 'ت@1'], { 'أ@1': a.o['أ@1'] })
    const s = await user('STUDENT')
    const { id: membershipId } = await member(s, a, a.all, START)
    await saved(transferStudent(at(admin, TODAY), {
      membershipId, classId: b.id, offeringIds: b.all, date: TODAY, confirmed: [],
    }))
    await together([...a.all, b.o['ت@1']])
    await stops({ [s]: [{ code: 'W10', params: { class: b.name } }, W24('ب', 'أ')] }, (confirmed) =>
      undoMembership(at(admin, TODAY), { membershipId, confirmed })
    )
    expect(await countingOf(s)).toEqual([`${a.name} أ@1 y1:CLASS counts`, `${a.name} ب@1 y1:CLASS counts`])
  })
})

it('withdrawYearResult stops for the subjects that move from the class that closes', async () => {
  const a = await klass(thisYear, 1, ['أ@1', 'ب@1'])
  const b = await klass(thisYear, 2, ['ب@1', 'ت@1'], { 'ب@1': a.o['ب@1'] })
  await together([...a.all, b.o['ت@1']])
  const s = await user('STUDENT')
  const { id: membershipId } = await member(s, a, [a.o['أ@1']], START)
  await saved(insist((confirmed) =>
    recordYearResult(at(admin, TODAY), { memberships: [{ id: membershipId }], result: 'PASSED', confirmed })
  ))
  await member(s, b, b.all, TODAY)
  const run = (list: string[]) => withdrawYearResult(at(admin, TODAY), { membershipId, confirmed: list })
  await stops({ [s]: [{ code: 'W10', params: { class: b.name } }, W24('ب', 'أ')] }, run)
})

it('needs as many queries for 40 students as for one', async () => {
  const [from, c] = [await klass(thisYear, 1, []), await klass(thisYear, 1, ['أ@1', 'ب@1', 'ت@1'])]
  const next = await klass(nextYear, 2, ['ج@1', 'ح@1'])
  await together(c.all)
  await together(next.all, '2031-10-06')
  const measure = async (size: number) => {
    const studentIds: string[] = []
    const membershipIds: string[] = []
    for (let i = 0; i < size; i++) {
      studentIds.push(await user('STUDENT'))
      const waits = await user('STUDENT')
      membershipIds.push((await member(waits, from, [], START)).id)
      await passed(waits, membershipIds[i])
    }
    const query = vi.spyOn(Client.prototype, 'query')
    const count = async (expected: number, run: (list: string[]) => Promise<Outcome<unknown>>) => {
      query.mockClear()
      const first = await run([])
      expect(codes(first)).toBe(Array(expected * size).fill('W24').join(' '))
      expect(codes(await run(fingerprints(first)))).toBe('saved')
      return query.mock.calls.length
    }
    const input = { classId: c.id, studentIds, offeringIds: c.all, startedOn: TODAY }
    const counts = [
      await count(3, (list) => addStudents(at(admin, TODAY), { ...input, confirmed: list })),
      await count(1, (list) => placeStudents(at(admin, NEXT_YEAR), { membershipIds, classId: next.id, confirmed: list })),
    ]
    query.mockRestore()
    return counts
  }
  const one = await measure(1)
  expect(await measure(40)).toEqual(one)
  expect(Math.min(...one)).toBeGreaterThan(5)
})
