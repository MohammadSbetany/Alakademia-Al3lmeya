import { setTimeout as sleep } from 'node:timers/promises'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fail, hebronDay, type Outcome } from '@/lib/academics'
import { recordChange, runChange, type Change } from '@/lib/academics/change'
import { groupWarnings } from '@/lib/academics/warnings'
import { deactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import { at, codes, klass, user, year } from './world'

const SAVED = { success: true as const, data: null }

let admin: string
let offeringId: string

beforeAll(async () => {
  admin = await user('ADMIN')
  offeringId = (await klass(await year(2030), 1, ['فقه@1'])).o['فقه@1']
})

const newAction = ({ tx, now, actorId }: Change, studentId: string) =>
  tx.studentAction.create({ data: { studentId, recordedById: actorId, createdAt: now } })
const actionsOf = (studentId: string) => db.studentAction.count({ where: { studentId } })
const entriesOf = (studentId: string) =>
  db.auditLog.findMany({ where: { details: { path: ['studentId'], equals: studentId } } })

/** A small change that touches users through foreign keys, as the real operations do */
async function assignAndRecord(change: Change, teacherId: string): Promise<Outcome<null>> {
  await change.tx.teacherAssignment.create({
    data: { offeringId, teacherId, startedById: teacherId, startedOn: change.now },
  })
  await sleep(5)
  await recordChange(change, [{ action: 'teacher_assigned', details: { teacherId } }])
  return SAVED
}

/** The strongest lock that a change of accounts could take: it also blocks foreign keys to the user */
const deactivateStrictly = (actor: string, target: string) =>
  db.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT id FROM users WHERE role = 'ADMIN' AND deactivated_at IS NULL ORDER BY id FOR UPDATE`
    await sleep(3)
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${target}::uuid FOR UPDATE`
    await tx.user.update({ where: { id: target }, data: { deactivatedAt: new Date() } })
    await tx.session.deleteMany({ where: { userId: target } })
    await tx.auditLog.create({ data: { userId: actor, action: 'account_deactivated', details: {} } })
  })

describe('runChange', () => {
  it('gives the moment, the day in Hebron and the person', async () => {
    const late = new Date('2030-06-30T21:30:00Z')
    const ctx = { actor: { id: admin, role: 'ADMIN' as const }, ipAddress: '203.0.113.5', clock: () => late }
    let seen: Partial<Change> = {}
    await runChange(ctx, async ({ tx: _tx, ...change }) => {
      seen = change
      return SAVED
    })
    expect(seen).toEqual({
      now: late, today: '2030-07-01', clock: ctx.clock, actorId: admin, role: 'ADMIN', automatic: false, ipAddress: '203.0.113.5',
      validUntil: null, afterCommit: [],
    })
    await runChange({ ...ctx, actor: 'automatic' }, async (change) => {
      seen = change
      return SAVED
    })
    expect(seen).toMatchObject({ actorId: null, role: null, automatic: true })
  })

  it('runs parallel changes one after the other, and each one sees what the one before saved', async () => {
    const student = await user('STUDENT')
    const ctx = { ...at(admin, '2030-09-01'), clock: () => new Date() }
    const run = () =>
      runChange(ctx, async (change) => {
        const before = await change.tx.studentAction.count({ where: { studentId: student } })
        await sleep(5)
        await newAction(change, student)
        return { success: true, data: { before, now: change.now.getTime() } }
      })
    const results = await Promise.all(Array.from({ length: 12 }, run))
    const saved = results.flatMap((result) => (result.success ? [result.data] : []))
    saved.sort((a, b) => a.before - b.before)
    expect(saved.map(({ before }) => before)).toEqual(Array.from({ length: 12 }, (_, i) => i))
    // The times have the same order as the changes, because the clock is read after the wait
    expect(saved.map(({ now }) => now)).toEqual(saved.map(({ now }) => now).sort((a, b) => a - b))
  })

  it('saves nothing when the answer is an error or a warning', async () => {
    const student = await user('STUDENT')
    const answers: Outcome<null>[] = [
      { success: false, error: 'academics.reasonRequired', field: 'reason' },
      { success: false, warnings: groupWarnings({ id: student, name: 'x' }, [{ code: 'W9', params: {} }]) },
    ]
    for (const answer of answers) {
      const outcome = await runChange(at(admin, '2030-09-01'), async (change) => {
        await newAction(change, student)
        await recordChange(change, [{ action: 'class_student_added', details: { studentId: student } }])
        return answer
      })
      expect(outcome).toEqual(answer)
    }
    expect(await actionsOf(student)).toBe(0)
    expect(await entriesOf(student)).toEqual([])
  })

  it('saves nothing when the work fails, and does not hide the error', async () => {
    const student = await user('STUDENT')
    const work = vi.fn(async (change: Change) => {
      await newAction(change, student)
      throw new Error('stop')
    })
    await expect(runChange(at(admin, '2030-09-01'), work)).rejects.toThrow('stop')
    expect(work).toHaveBeenCalledTimes(1)
    expect(await actionsOf(student)).toBe(0)
  })

  it('answers that the data has changed when a unique index refuses the change', async () => {
    const teacher = await user('TEACHER')
    const assign = () => runChange(at(admin, '2030-09-01'), (change) => assignAndRecord(change, teacher))
    expect((await Promise.all([assign(), assign()])).map(codes).sort()).toEqual(['academics.staleData', 'saved'])
    expect(await db.teacherAssignment.count({ where: { teacherId: teacher } })).toBe(1)
  })

  it('runs again after a unique index refused the change, and then sees the row that was faster', async () => {
    const teacher = await user('TEACHER')
    const seen: number[] = []
    const assign = () => runChange(at(admin, '2030-09-01'), async (change) => {
      const before = await change.tx.teacherAssignment.count({ where: { teacherId: teacher } })
      seen.push(before)
      if (before > 0) return SAVED
      await sleep(50) // Both have looked before one of them saves
      return assignAndRecord(change, teacher)
    }, null)
    expect((await Promise.all([assign(), assign()])).map(codes)).toEqual(['saved', 'saved'])
    expect(seen).toEqual([0, 0, 1])
    expect(await db.auditLog.count({ where: { details: { path: ['teacherId'], equals: teacher } } })).toBe(1)
  })

  it('waits at most 5 seconds for another change, and then says that the site is busy', async () => {
    const student = await user('STUDENT')
    let free = () => {}
    const holder = db.$transaction(async (tx) => {
      await waitForKeys(tx, ['academic-structure'])
      await new Promise<void>((resolve) => (free = resolve))
    })
    await sleep(100)
    const start = performance.now()
    const outcome = await runChange(at(admin, '2030-09-01'), async (change) => {
      await newAction(change, student)
      return SAVED
    })
    const waited = performance.now() - start
    free()
    await holder
    expect(codes(outcome)).toBe('auth.busy')
    expect(waited).toBeGreaterThan(4_500)
    expect(waited).toBeLessThan(8_000)
    expect(await actionsOf(student)).toBe(0)
  }, 15_000)
})

describe('another lock, or none', () => {
  /** Holds these advisory locks while `run` works */
  async function holding<T>(keys: string[], run: () => Promise<T>): Promise<T> {
    let free = () => {}
    const held = Promise.withResolvers<void>()
    const holder = db.$transaction(async (tx) => {
      await waitForKeys(tx, keys)
      held.resolve()
      await new Promise<void>((resolve) => (free = resolve))
    })
    await held.promise
    try {
      return await run()
    } finally {
      free()
      await holder
    }
  }

  it.each([null, 'another-lock'])('does not wait for changes of the structure: %s', async (lock) => {
    const student = await user('STUDENT')
    const outcome = await holding(['academic-structure'], () =>
      runChange(
        at(admin, '2030-09-01'),
        async (change) => {
          await newAction(change, student)
          return SAVED
        },
        lock
      )
    )
    expect(codes(outcome)).toBe('saved')
    expect(await actionsOf(student)).toBe(1)
  })

  it('waits for the lock that was named', async () => {
    let done = false
    let change: Promise<unknown> = Promise.resolve()
    await holding(['another-lock'], async () => {
      change = runChange(at(admin, '2030-09-01'), async () => SAVED, 'another-lock').then(() => (done = true))
      await sleep(200)
      expect(done).toBe(false)
    })
    await change
    expect(done).toBe(true)
  })

  it('still checks the acting user first, and says busy after a row lock of 5 seconds', async () => {
    const former = await user('ADMIN')
    await db.user.update({ where: { id: former }, data: { deactivatedAt: new Date() } })
    const work = vi.fn(async () => SAVED)
    expect(codes(await runChange(at(former, '2030-09-01'), work, null))).toBe('auth.actionForbidden')
    expect(work).not.toHaveBeenCalled()

    const acting = await user('ADMIN')
    let free = () => {}
    const locked = Promise.withResolvers<void>()
    const holder = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${acting}::uuid FOR UPDATE`
      locked.resolve()
      await new Promise<void>((resolve) => (free = resolve))
    }, { timeout: 15_000 })
    await locked.promise
    const outcome = await runChange(at(acting, '2030-09-01'), work, null)
    free()
    await holder
    expect(codes(outcome)).toBe('auth.busy')
  }, 15_000)
})

it('gives back which records stopped the action', async () => {
  const answer = fail('academics.staleData')
  const refused = [{ id: offeringId, error: 'academics.offeringDoesNotFit' as const }]
  const outcome = await runChange(at(admin, '2030-09-01'), async () => ({ ...answer, refused }))
  expect(outcome).toEqual({ ...answer, refused })
})

it('says that the site is busy when no connection is free for 5 seconds', async () => {
  const frees: (() => void)[] = []
  const holders = Array.from({ length: 10 }, () => // The size of the pool
    db.$transaction(() => new Promise<void>((resolve) => frees.push(resolve)))
  )
  await sleep(300)
  const work = vi.fn(async () => SAVED)
  const outcome = await runChange(at(admin, '2030-09-01'), work)
  for (const free of frees) free()
  await Promise.all(holders)
  expect(frees).toHaveLength(10)
  expect(codes(outcome)).toBe('auth.busy')
  expect(work).not.toHaveBeenCalled()
}, 15_000)

it('says that the site is busy, and saves nothing, when all waits together pass the limit of a transaction', async () => {
  const student = await user('STUDENT')
  const change = (slow: (c: Change) => Promise<unknown>, then = async () => {}) =>
    runChange(at(admin, '2030-09-01'), async (c) => {
      await newAction(c, student)
      await slow(c) // No wait reaches lock_timeout, but Prisma ends the transaction after 10 seconds
      await then()
      return SAVED
    }, null)
  const waits = async ({ tx }: Change) => { for (let i = 0; i < 3; i++) await tx.$queryRaw`SELECT pg_sleep(3.5)::text` }
  // The next query or the commit finds the transaction closed
  const outcomes = await Promise.all([change(waits), change(waits, () => sleep(500)), change(async () => sleep(10_500))])
  expect(outcomes.map(codes)).toEqual(['auth.busy', 'auth.busy', 'auth.busy'])
  expect(await actionsOf(student)).toBe(0)
}, 25_000)

describe('a lost deadlock', () => {
  const loseUntil = async (lastTry: number, student: string) => {
    const work = vi.fn(async (change: Change) => {
      await newAction(change, student)
      if (work.mock.calls.length < lastTry) {
        await change.tx.$executeRaw`DO $$ BEGIN RAISE EXCEPTION 'x' USING ERRCODE = '40P01'; END $$`
      }
      return SAVED
    })
    const outcome = runChange(at(admin, '2030-09-01'), work)
    return { outcome: await outcome.catch((error: { code: string }) => error.code), tries: work.mock.calls.length }
  }

  it('is repeated, and saved once', async () => {
    const student = await user('STUDENT')
    expect(await loseUntil(3, student)).toEqual({ outcome: SAVED, tries: 3 })
    expect(await actionsOf(student)).toBe(1)
  })

  it('is an error after the third try', async () => {
    const student = await user('STUDENT')
    expect(await loseUntil(99, student)).toEqual({ outcome: 'P2010', tries: 3 })
    expect(await actionsOf(student)).toBe(0)
  })
})

describe('the acting user', () => {
  const NOBODY = '00000000-0000-4000-8000-000000000000'

  it('must be active, and must still have the role', async () => {
    const work = vi.fn(async () => SAVED)
    const former = await user('ADMIN')
    await db.user.update({ where: { id: former }, data: { deactivatedAt: new Date() } })
    const teacher = await user('TEACHER') // at() says that this is an admin
    for (const id of [former, teacher, NOBODY]) {
      expect(codes(await runChange(at(id, '2030-09-01'), work))).toBe('auth.actionForbidden')
    }
    expect(work).not.toHaveBeenCalled()
  })

  it('changes nothing when the account is deactivated while the change waits', async () => {
    const [first, second] = [await user('ADMIN'), await user('ADMIN')]
    const teacher = await user('TEACHER')
    let release = () => {}
    const deactivation = db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: second }, data: { deactivatedAt: new Date() } })
      await new Promise<void>((resolve) => (release = resolve))
    })
    await sleep(100)
    const change = runChange(at(second, '2030-09-01'), (c) => assignAndRecord(c, teacher))
    await sleep(100)
    release()
    await deactivation
    expect(codes(await change)).toBe('auth.actionForbidden')
    expect(await db.teacherAssignment.count({ where: { teacherId: teacher } })).toBe(0)
    expect(codes(await runChange(at(first, '2030-09-01'), async () => SAVED))).toBe('saved')
  })
})

describe('next to the deactivation of accounts', () => {
  const readDeadlocks = async () => {
    await sleep(1_200) // PostgreSQL writes the counter about once a second
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`
      SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()`
    return n
  }

  const deactivate = (actor: string, target: string) => deactivateAccount({ id: actor, ipAddress: null }, target)

  it.each<[string, (actor: string, target: string) => Promise<unknown>]>([
    ['the real deactivation', async (actor, target) => expect(await deactivate(actor, target)).toEqual(SAVED)],
    ['a deactivation with stronger locks', deactivateStrictly],
  ])('has no deadlock in 60 rounds: %s', async (_case, run) => {
    const admins = [await user('ADMIN'), await user('ADMIN'), await user('ADMIN')]
    const before = await readDeadlocks()
    const seen = new Set<string>()
    for (let i = 0; i < 60; i++) {
      const teacher = await user('TEACHER')
      const [outcome] = await Promise.all([
        runChange(at(admins[i % 3], '2030-09-01'), (change) => assignAndRecord(change, teacher)),
        sleep(i % 12).then(() => run(admins[(i + 1) % 3], teacher)),
      ])
      seen.add(codes(outcome))
    }
    expect([...seen]).toEqual(['saved'])
    expect(await readDeadlocks()).toBe(before)
  }, 60_000)

  it('saves a change of an admin who is deactivated at the same time completely, or not at all', async () => {
    const before = await readDeadlocks()
    for (let i = 0; i < 20; i++) {
      const [acting, teacher] = [await user('ADMIN'), await user('TEACHER')]
      const [outcome, deactivated] = await Promise.all([
        sleep(i % 5).then(() => runChange(at(acting, '2030-09-01'), (change) => assignAndRecord(change, teacher))),
        sleep(i % 3).then(() => deactivate(admin, acting)),
      ])
      expect(deactivated).toEqual(SAVED)
      const saved = codes(outcome) === 'saved'
      if (!saved) expect(codes(outcome)).toBe('auth.actionForbidden')
      expect(await db.teacherAssignment.count({ where: { teacherId: teacher } })).toBe(saved ? 1 : 0)
      expect(await db.auditLog.count({ where: { userId: acting } })).toBe(saved ? 1 : 0)
    }
    expect(await readDeadlocks()).toBe(before)
  }, 30_000)

  // Shows that the 60 rounds with stronger locks can find a deadlock
  it('would have deadlocks without the lock on the acting user', async () => {
    const teacher = await user('TEACHER')
    let lost = 0
    for (let i = 0; i < 3; i++) {
      const results = await Promise.allSettled([
        db.$transaction(async (tx) => {
          const ended = { endedOn: new Date(), endedById: teacher }
          await tx.teacherAssignment.create({
            data: { offeringId, teacherId: teacher, startedById: teacher, startedOn: new Date(), ...ended },
          })
          await sleep(30)
          await tx.auditLog.create({ data: { userId: admin, action: 'test', details: {} } })
        }),
        sleep(8).then(() => deactivateStrictly(admin, teacher)),
      ])
      lost += results.filter((result) => result.status === 'rejected').length
      await db.user.update({ where: { id: teacher }, data: { deactivatedAt: null } })
    }
    expect(lost).toBeGreaterThan(0)
  }, 30_000)
})

describe('recordChange', () => {
  const record = (actor: string, details: { studentId: string; reason?: string }) =>
    runChange(at(actor, '2030-09-01'), async (change) => {
      await newAction(change, details.studentId)
      await recordChange(change, [{ action: 'class_student_left', details }])
      return SAVED
    })

  it('saves the entries with the change', async () => {
    const student = await user('STUDENT')
    await record(admin, { studentId: student })
    expect(await entriesOf(student)).toMatchObject([
      { userId: admin, action: 'class_student_left', details: { studentId: student } },
    ])
    expect((await entriesOf(student))[0].details).toEqual({ studentId: student })
  })

  it('leaves nothing saved when an entry fails', async () => {
    const student = await user('STUDENT')
    // PostgreSQL cannot store this character
    await expect(record(admin, { studentId: student, reason: '\u0000' })).rejects.toThrow()
    expect(await actionsOf(student)).toBe(0)
    expect(await entriesOf(student)).toEqual([])
  })

  it('marks an automatic change, which has no user', async () => {
    const student = await user('STUDENT')
    expect(codes(await record('automatic', { studentId: student }))).toBe('saved')
    const [entry] = await entriesOf(student)
    expect(entry.userId).toBeNull()
    expect(entry.details).toEqual({ studentId: student, automatic: true })
    expect(await db.studentAction.findFirst({ where: { studentId: student } })).toMatchObject({ recordedById: null })
  })

  it.each([
    ['هاتفه 0599123456 لا يعمل', 'هاتفه … لا يعمل'],
    ['٠٥٩٩١٢٣٤٥٦', '…'],
    ['1234567 و ۱۲۳۴۵۶۷', '… و …'],
    ['هاتفه 0599 123 456 أو ٠٥٩٩-١٢٣-٤٥٦', 'هاتفه … أو …'],
    ['هاتفه +970 599 123 456', 'هاتفه …'],
    ['من 05-10-2026 إلى 2026-12-27، 20 علامة', 'من 05-10-2026 إلى 2026-12-27، 20 علامة'],
    ['غادر في 2030-12-01، الصف 123456', 'غادر في 2030-12-01، الصف 123456'],
    // An ID number in groups, as people write it to read it out
    ['رقم هويته 123 456 789', 'رقم هويته …'],
    ['رقم هويته 123.456.789 أو 123–456–789', 'رقم هويته … أو …'],
    ['اتصل 0599.123.456 أو (0599) 123 456 أو ٠٥٩٩/١٢٣٤٥٦', 'اتصل … أو (… أو …'],
    ['من 05/09/2026 10:30 حتى 05.10.2026 12:00، 2026/2027', 'من 05/09/2026 10:30 حتى 05.10.2026 12:00، 2026/2027'],
    ['هويته ٩٨٧-٦٥٤-٣٢١ أو 1234 56789', 'هويته … أو …'],
    ['العام 2025-2026، من 2026-01-05 إلى 2026-06-30، 120 طالبا في 3 صفوف', 'العام 2025-2026، من 2026-01-05 إلى 2026-06-30، 120 طالبا في 3 صفوف'],
    // Numbers of another form (foundation-auth, Requirement 23). Every kind: unit/security/hide-numbers
    ['هاتفه +962 (79) 123.4567 وجوازه KB123456', 'هاتفه … وجوازه …'],
  ])('hides 7 or more digits in the reason: %s', async (reason, expected) => {
    const student = await user('STUDENT')
    await record(admin, { studentId: student, reason })
    expect((await entriesOf(student))[0].details).toEqual({ studentId: student, reason: expected })
  })

  // Admin can type or paste a phone number into the name of a class or subject too
  it('hides them in every other text, at any depth, but not in IDs', async () => {
    const student = await user('STUDENT')
    const classId = '01234567-1234-4123-8123-012345678901'
    const details = (name: string) => ({
      studentId: student,
      new: { name, date: '2026-12-27', subjects: [{ subjectId: classId }] },
      warnings: [{ code: 'W1', params: { count: 4, subjects: ['فقه', name] } }],
    })
    await runChange(at(admin, '2030-10-01'), async (change) => {
      await recordChange(change, [{ action: 'class_created', details: details('صف 0599123456') }])
      return SAVED
    })
    expect((await entriesOf(student))[0].details).toEqual(details('صف …'))
  })
})

it('uses the day in Hebron in the test helper', () => {
  expect(hebronDay(at(admin, '2030-09-01').clock())).toBe('2030-09-01')
})
