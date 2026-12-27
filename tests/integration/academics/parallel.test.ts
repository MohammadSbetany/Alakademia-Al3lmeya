import { Client } from 'pg' // Comes with @prisma/adapter-pg. Only to count the queries
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  addStudents, endMembership, enrollInSubject, removeClassSubject, transferStudent, type Outcome,
} from '@/lib/academics'
import { db } from '@/lib/db'
import { at, codes, fingerprints, insist, klass, tally, user, year, type TestClass } from './world'

// Two admins who work at the same moment

const START = '2030-09-01'
const TODAY = '2030-10-01'

let admins: [string, string]
let thisYear: string
beforeAll(async () => {
  admins = [await user('ADMIN'), await user('ADMIN')]
  thisYear = await year(2030)
})

const students = (count: number) => Promise.all(Array.from({ length: count }, () => user('STUDENT')))
const add = (admin: string, c: TestClass, studentIds: string[], confirmed: string[] = [], today = START) =>
  addStudents(at(admin, today), { classId: c.id, studentIds, offeringIds: c.all, startedOn: today, confirmed })

describe('a student who is added to two classes at once', () => {
  it('gets one main membership in each of 20 rounds, and the other admin sees W10', async () => {
    const [a, b] = [await klass(thisYear, 1, ['فقه@1']), await klass(thisYear, 1, ['نحو@1'])]
    const everyone = await students(20)
    const answers: Outcome<unknown>[] = []
    for (const s of everyone) {
      answers.push(...(await Promise.all([add(admins[0], a, [s]), add(admins[1], b, [s])])))
    }
    expect(tally(answers)).toEqual({ saved: 20, W10: 20 })
    const open = { studentId: { in: everyone }, kind: 'MAIN', endedOn: null } as const
    expect(await db.classMembership.count({ where: open })).toBe(20)
  })

  it('is transferred when both admins insist, and is never in both', async () => {
    const [a, b] = [await klass(thisYear, 1, ['فقه@1']), await klass(thisYear, 1, ['نحو@1'])]
    for (const s of await students(10)) {
      const both = await Promise.all([
        insist((confirmed) => add(admins[0], a, [s], confirmed)),
        insist((confirmed) => add(admins[1], b, [s], confirmed)),
      ])
      expect(tally(both)).toEqual({ saved: 2 })
      const memberships = await db.classMembership.findMany({ where: { studentId: s } })
      expect(memberships.map((m) => m.endKind).sort()).toEqual(['TRANSFERRED', null])
      expect(await db.enrollment.count({ where: { studentId: s, endedOn: null } })).toBe(1)
    }
  })

  it('is added once when the same request comes 5 times', async () => {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const [s] = await students(1)
    const answers = await Promise.all(Array.from({ length: 5 }, () => add(admins[0], c, [s])))
    expect(tally(answers)).toEqual({ saved: 1, 'academics.alreadyInClass': 4 })
    expect(await db.auditLog.count({ where: { details: { path: ['studentId'], equals: s } } })).toBe(1)
  })
})

describe('two transfers at once', () => {
  const openMain = (studentId: string) =>
    db.classMembership.findFirstOrThrow({ where: { studentId, kind: 'MAIN', endedOn: null } })
  const clock = vi.fn(at('automatic', TODAY).clock)
  const move = async (admin: string, s: string, to: TestClass) => {
    const { id: membershipId } = await openMain(s)
    return () =>
      transferStudent({ ...at(admin, TODAY), clock }, {
        membershipId, classId: to.id, offeringIds: [], date: TODAY, confirmed: [],
      })
  }
  const sharing = async () => {
    const a = await klass(thisYear, 1, ['فقه@1', 'تفسير@1', 'حديث@2'])
    const b = await klass(thisYear, 1, ['فقه@1', 'تفسير@1', 'حديث@2'], { 'فقه@1': a.o['فقه@1'] })
    return { a, b }
  }

  it('20 opposite ones between classes that share an offering are all saved, without a deadlock', async () => {
    const { a, b } = await sharing()
    const [inA, inB] = [await students(10), await students(10)]
    expect(codes(await add(admins[0], a, inA))).toBe('saved')
    expect(codes(await add(admins[0], b, inB))).toBe('saved')
    const runs = [
      ...(await Promise.all(inA.map((s, i) => move(admins[i % 2], s, b)))),
      ...(await Promise.all(inB.map((s, i) => move(admins[(i + 1) % 2], s, a)))),
    ]
    clock.mockClear()
    expect(tally(await Promise.all(runs.map((run) => run())))).toEqual({ saved: 20 })
    // After a deadlock, a change reads the clock again
    expect(clock).toHaveBeenCalledTimes(20)
    for (const s of [...inA, ...inB]) {
      expect(await db.enrollment.count({ where: { studentId: s, endedOn: null } })).toBe(3)
    }
  })

  it('of one student to two classes save one, and the other admin sees that the data changed', async () => {
    const { a, b } = await sharing()
    const c = await klass(thisYear, 1, ['فقه@1'], { 'فقه@1': a.o['فقه@1'] })
    for (const s of await students(10)) {
      await add(admins[0], a, [s])
      const runs = [await move(admins[0], s, b), await move(admins[1], s, c)]
      expect(tally(await Promise.all(runs.map((run) => run())))).toEqual({ saved: 1, 'academics.staleData': 1 })
      await openMain(s)
    }
  })

  it('a transfer and a leaving save one of the two', async () => {
    const { a, b } = await sharing()
    for (const s of await students(10)) {
      await add(admins[0], a, [s])
      const transfer = await move(admins[0], s, b)
      const { id: membershipId } = await openMain(s)
      const leaving = { membershipId, kind: 'LEFT', reason: 'x', endedOn: TODAY } as const
      const both = [transfer(), endMembership(at(admins[1], TODAY), leaving)]
      expect(tally(await Promise.all<Outcome<unknown>>(both))).toEqual({ saved: 1, 'academics.staleData': 1 })
    }
  })
})

it('the limit of 3 holds for 8 requests at once, also when admin confirms the number 4 (9.4)', async () => {
  const c = await klass(thisYear, 1, ['فقه@1', 'تفسير@1'])
  const names = ['نحو', 'سيرة', 'أصول', 'حديث', 'عقيدة', 'تجويد', 'سلوك', 'تاريخ']
  const extra = await klass(thisYear, 2, names.map((name) => `${name}@1`))
  const [s] = await students(1)
  await add(admins[0], c, [s])
  const enroll = (offeringId: string, confirmed: string[] = []) =>
    enrollInSubject(at(admins[1], TODAY), {
      studentId: s, classId: extra.id, offeringId, countedStudyYear: 2, confirmed,
    })
  const counting = () => db.enrollment.count({ where: { studentId: s, endedOn: null } })

  const first = await Promise.all(extra.all.map((o) => enroll(o)))
  expect(tally(first)).toEqual({ saved: 1, W1: 7 })
  expect(await counting()).toBe(3)

  // Each admin saw 'the 4th subject is ...', and only one of them is still right
  const left = extra.all.filter((_, i) => !first[i].success)
  const seen = await Promise.all(left.map((o) => enroll(o)))
  const second = await Promise.all(left.map((o, i) => enroll(o, fingerprints(seen[i]))))
  expect(tally(second)).toEqual({ saved: 1, W1: 6 })
  expect(await counting()).toBe(4)
  const entries = await db.auditLog.findMany({
    where: { action: 'enrollment_created', details: { path: ['studentId'], equals: s } },
  })
  const counts = entries.flatMap(({ details }) =>
    (details as { warnings: { params: { count: number } }[] }).warnings.map((w) => w.params.count)
  )
  expect(counts).toEqual([4])
})

it('a subject that is removed while students are added never keeps an active enrollment', async () => {
  const answers: Outcome<unknown>[] = []
  for (let round = 0; round < 20; round++) {
    const c = await klass(thisYear, 1, ['فقه@1'])
    const [s] = await students(1)
    const { id: classSubjectId } = await db.classSubject.findFirstOrThrow({ where: { classId: c.id } })
    const remove = () =>
      insist((confirmed) => removeClassSubject(at(admins[1], TODAY), { classSubjectId, confirmed }))
    const run = [() => add(admins[0], c, [s], [], TODAY), remove]
    if (round % 2) run.reverse()
    const outcomes = await Promise.all(run.map((start) => start()))
    if (round % 2) outcomes.reverse()
    answers.push(...outcomes)
    // The page of the first admin was older than the removal, or the student was in the subject before it
    expect(codes(outcomes[0])).toMatch(/^(saved|academics\.staleData)$/)
    expect(await db.enrollment.count({ where: { studentId: s, endedOn: null } })).toBe(outcomes[1].success ? 0 : 1)
  }
  expect(tally(answers).saved).toBeGreaterThanOrEqual(20)
})

it('100 students in one action need as many queries as one, also when they are transferred', async () => {
  const names = ['فقه@1', 'تفسير@1', 'حديث@1', 'نحو@2', 'سيرة@2', 'أصول@2']
  const a = await klass(thisYear, 1, names)
  const b = await klass(thisYear, 1, names, { 'فقه@1': a.o['فقه@1'], 'نحو@2': a.o['نحو@2'] })
  const query = vi.spyOn(Client.prototype, 'query')
  const measure = async (run: () => Promise<Outcome<unknown>>) => {
    query.mockClear()
    const start = performance.now()
    expect(codes(await run())).toBe('saved')
    return { queries: query.mock.calls.length, ms: performance.now() - start }
  }
  const [one, many] = [await students(1), await students(100)]
  const added = [await measure(() => add(admins[0], a, one)), await measure(() => add(admins[0], a, many))]
  const move = async (list: string[]) => {
    const confirmed = fingerprints(await add(admins[0], b, list, [], TODAY))
    return measure(() => add(admins[0], b, list, confirmed, TODAY))
  }
  const moved = [await move(one), await move(many)]
  query.mockRestore()
  expect(added[0].queries).toBeGreaterThan(5)
  expect([added[1].queries, moved[1].queries]).toEqual([added[0].queries, moved[0].queries])
  for (const { ms } of [...added, ...moved]) expect(ms).toBeLessThan(3_000)
  console.log('100 students:', Math.round(added[1].ms), 'ms added,', Math.round(moved[1].ms), 'ms transferred')
  expect(await db.enrollment.count({ where: { studentId: { in: many }, endedOn: null } })).toBe(600)
  expect(await db.enrollmentMove.count({ where: { enrollment: { studentId: { in: many } } } })).toBe(200)
})
