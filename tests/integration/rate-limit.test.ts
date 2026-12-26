import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  beginAttempt,
  clearPhoneIdFailures,
  failAttempt,
  succeedAttempt,
  type AttemptInput,
} from '@/lib/auth'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import { computeIdNumberHmac } from '@/lib/security'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'

const MINUTE = 60_000
const LOCK = 15 * MINUTE

const idNumbers: string[] = []
let count = 0

// A new phone, ID number and IP address each time, so the tests do not count each other
function person(overrides: Partial<AttemptInput> = {}): AttemptInput {
  count += 1
  const idNumber = String(100_000_000 + count)
  idNumbers.push(idNumber)
  return {
    phoneNumber: `05${String(count).padStart(8, '0')}`,
    idNumberHmac: computeIdNumberHmac(idNumber),
    ipAddress: `10.0.${count >> 8}.${count & 255}`,
    attemptType: 'login',
    ...overrides,
  }
}

async function begin(input: AttemptInput) {
  const attempt = await beginAttempt(input)
  if (!attempt) throw new Error('the attempt was blocked')
  return attempt
}

async function fail(input: AttemptInput, times = 1) {
  for (let i = 0; i < times; i++) await failAttempt(await begin(input), null)
}

async function succeed(input: AttemptInput) {
  const attempt = await begin(input)
  await db.$transaction((tx) => succeedAttempt(tx, attempt))
  return attempt
}

const phoneIdKey = (input: AttemptInput) => `phone-id:${input.phoneNumber}:${input.idNumberHmac}`
const findLock = (identifier: string) => db.rateLimitLock.findUnique({ where: { identifier } })
const countAttempts = (phoneNumber: string) => db.loginAttempt.count({ where: { phoneNumber } })

function lockEntries(ipAddress: string | null) {
  return db.auditLog.findMany({
    where: { action: 'login_rate_limited', ipAddress },
    orderBy: { createdAt: 'asc' },
  })
}

// Only the date is replaced: timers and the database keep running normally
function setTime(time: number) {
  vi.useFakeTimers({ toFake: ['Date'], now: time })
}

let output: unknown[]

beforeAll(() => {
  output = captureOutput()
})

afterEach(() => {
  vi.useRealTimers()
})

afterAll(() => {
  vi.restoreAllMocks()
})

describe('recording a failure', () => {
  it('saves the attempt before the check, and its result and audit entry after it', async () => {
    const input = person({ attemptType: 'activation' })
    const attempt = await begin(input)
    const where = { id: attempt.id }
    expect(await db.loginAttempt.findUnique({ where })).toMatchObject({ ...input, successful: null })

    const { id: userId } = await db.user.create({
      data: {
        fullName: 'مستخدم تجريبي',
        phoneNumber: input.phoneNumber,
        idNumberHmac: input.idNumberHmac,
        idNumberLast4: '0000',
        role: 'STUDENT',
      },
    })
    await failAttempt(attempt, userId)
    expect(await db.loginAttempt.findUnique({ where })).toMatchObject({ ...input, successful: false })
    expect(await db.auditLog.findMany({ where: { ipAddress: input.ipAddress } })).toMatchObject([
      { action: 'login_failed', userId, details: { attemptType: 'activation' } },
    ])
  })

  it('refuses a second result for the same attempt', async () => {
    const attempt = await begin(person())
    await failAttempt(attempt, null)
    await expect(failAttempt(attempt, null)).rejects.toMatchObject({ code: 'P2025' })
    expect(await db.auditLog.count({ where: { ipAddress: attempt.ipAddress } })).toBe(1)
  })

  it('keeps counting the attempt when the failure cannot be saved', async () => {
    const input = person()
    await fail(input, 4)
    const noSuchUser = '00000000-0000-4000-8000-000000000000'
    await expect(failAttempt(await begin(input), noSuchUser)).rejects.toMatchObject({ code: 'P2003' })
    expect(await beginAttempt(input)).toBeNull()
  })
})

describe('the three limits', () => {
  it('locks the phone + ID when the 5th failure is recorded', async () => {
    const input = person()
    const start = Date.now()
    setTime(start)
    await fail(input, 4)
    expect(await findLock(phoneIdKey(input))).toBeNull()

    const fifth = await begin(input)
    setTime(start + 2 * MINUTE)
    await failAttempt(fifth, null)
    // 15 minutes after the failure, not after the start of the attempt
    expect((await findLock(phoneIdKey(input)))?.lockedUntil).toEqual(new Date(start + 2 * MINUTE + LOCK))
    expect(await beginAttempt(input)).toBeNull()
    expect(await lockEntries(input.ipAddress)).toMatchObject([
      { userId: null, details: { tier: 'phone_id', attemptType: 'login' } },
    ])

    // Another ID with the same phone, and the same ID with another phone, are not locked
    expect(await beginAttempt(person({ phoneNumber: input.phoneNumber }))).not.toBeNull()
    expect(await beginAttempt(person({ idNumberHmac: input.idNumberHmac }))).not.toBeNull()
  })

  it('locks the phone when the 20th failure is recorded, with any ID and IP', async () => {
    const { phoneNumber } = person()
    for (let i = 0; i < 19; i++) await fail(person({ phoneNumber }))
    expect(await findLock(`phone:${phoneNumber}`)).toBeNull()

    const last = person({ phoneNumber })
    await fail(last)
    expect(await findLock(`phone:${phoneNumber}`)).not.toBeNull()
    expect(await lockEntries(last.ipAddress)).toMatchObject([{ details: { tier: 'phone' } }])
    expect(await beginAttempt(person({ phoneNumber }))).toBeNull()
    expect(await beginAttempt(person())).not.toBeNull()
  })

  it('locks the IP when the 50th failure is recorded, with any phone and ID', async () => {
    const { ipAddress } = person()
    for (let i = 0; i < 49; i++) await fail(person({ ipAddress }))
    expect(await findLock(`ip:${ipAddress}`)).toBeNull()

    await fail(person({ ipAddress }))
    expect(await findLock(`ip:${ipAddress}`)).not.toBeNull()
    expect(await lockEntries(ipAddress)).toMatchObject([{ details: { tier: 'ip' } }])
    expect(await beginAttempt(person({ ipAddress }))).toBeNull()
    expect(await beginAttempt(person())).not.toBeNull()
  })

  it('counts login and activation together', async () => {
    const input = person()
    await fail(input, 3)
    await fail({ ...input, attemptType: 'activation' }, 2)
    expect(await beginAttempt(input)).toBeNull()
    expect(await beginAttempt({ ...input, attemptType: 'activation' })).toBeNull()
  })

  it('skips only the IP limit when there is no trusted IP', async () => {
    for (let i = 0; i < 51; i++) await fail(person({ ipAddress: null }))
    expect(await beginAttempt(person({ ipAddress: null }))).not.toBeNull()
    expect(await db.rateLimitLock.count({ where: { identifier: { startsWith: 'ip:null' } } })).toBe(0)

    const input = person({ ipAddress: null })
    await fail(input, 5)
    expect(await beginAttempt(input)).toBeNull()

    const { phoneNumber } = person()
    for (let i = 0; i < 20; i++) await fail(person({ phoneNumber, ipAddress: null }))
    expect(await beginAttempt(person({ phoneNumber, ipAddress: null }))).toBeNull()
  })
})

describe('what is counted', () => {
  it('does not record or count blocked requests', async () => {
    const input = person()
    await fail(input, 5)
    const lock = await findLock(phoneIdKey(input))
    const entries = await db.auditLog.count()

    for (let i = 0; i < 20; i++) expect(await beginAttempt(input)).toBeNull()
    expect(await countAttempts(input.phoneNumber)).toBe(5)
    expect(await db.auditLog.count()).toBe(entries)
    expect(await findLock(phoneIdKey(input))).toEqual(lock)
    // 25 requests, but only 5 count for the phone
    expect(await beginAttempt(person({ phoneNumber: input.phoneNumber }))).not.toBeNull()
  })

  it('counts attempts that are still being checked, without a lock or an audit entry', async () => {
    const input = person()
    const start = Date.now()
    setTime(start)
    await fail(input, 2)
    for (let i = 0; i < 3; i++) await begin(input)
    expect(await beginAttempt(input)).toBeNull()
    expect(await findLock(phoneIdKey(input))).toBeNull()
    expect(await lockEntries(input.ipAddress)).toEqual([])

    // If the server stopped during these checks, they count until 15 minutes have passed
    setTime(start + LOCK - 1)
    expect(await beginAttempt(input)).toBeNull()
    setTime(start + LOCK)
    expect(await beginAttempt(input)).not.toBeNull()
  })

  it('writes one audit entry for each lock, also when a slow check fails during the lock', async () => {
    const input = person()
    const start = Date.now()
    setTime(start)
    const slow = await begin(input)
    setTime(start + LOCK)
    await fail(input, 5)
    const lock = await findLock(phoneIdKey(input))

    setTime(start + LOCK + MINUTE)
    await failAttempt(slow, null)
    expect(await findLock(phoneIdKey(input))).toEqual(lock)
    expect(await lockEntries(input.ipAddress)).toHaveLength(1)
  })
})

describe('the 15 minutes', () => {
  it('count a failure until exactly 15 minutes after its attempt', async () => {
    const start = Date.now()
    const [before, after] = [person(), person()]
    setTime(start)
    await fail(before, 4)
    await fail(after, 4)

    setTime(start + LOCK - 1)
    await fail(before)
    expect(await beginAttempt(before)).toBeNull()

    setTime(start + LOCK)
    await fail(after)
    expect(await findLock(phoneIdKey(after))).toBeNull()
    expect(await beginAttempt(after)).not.toBeNull()
  })

  it('end the lock exactly 15 minutes after the failure that created it', async () => {
    const input = person()
    const start = Date.now()
    setTime(start)
    await fail(input, 5)

    setTime(start + LOCK - 1)
    expect(await beginAttempt(input)).toBeNull()

    // All 5 attempts are free again, and the next lock has its own audit entry
    setTime(start + LOCK)
    await fail(input, 4)
    expect(await lockEntries(input.ipAddress)).toHaveLength(1)
    await fail(input)
    expect((await findLock(phoneIdKey(input)))?.lockedUntil).toEqual(new Date(start + 2 * LOCK))
    expect(await lockEntries(input.ipAddress)).toHaveLength(2)
    expect(await beginAttempt(input)).toBeNull()
  })

  it('also work for the phone and the IP', async () => {
    const start = Date.now()
    const { phoneNumber, ipAddress } = person()
    const samePhone = () => person({ phoneNumber })
    const sameIp = () => person({ ipAddress })
    setTime(start)
    for (let i = 0; i < 20; i++) await fail(samePhone())
    for (let i = 0; i < 50; i++) await fail(sameIp())

    setTime(start + LOCK - 1)
    expect(await beginAttempt(samePhone())).toBeNull()
    expect(await beginAttempt(sameIp())).toBeNull()
    setTime(start + LOCK)
    expect(await beginAttempt(samePhone())).not.toBeNull()
    expect(await beginAttempt(sameIp())).not.toBeNull()
  })
})

describe('clearing failures', () => {
  it('happens after a success, only for that phone + ID', async () => {
    const input = person()
    const sibling = person({ phoneNumber: input.phoneNumber, ipAddress: input.ipAddress })
    await fail(input, 4)
    await fail(sibling, 4)

    const { id } = await succeed(input)
    expect(await db.loginAttempt.findUnique({ where: { id } })).toMatchObject({ successful: true })
    expect(await countAttempts(input.phoneNumber)).toBe(5) // the success and 4 failures of the sibling

    // Free again for 5 failures, but the next failure of the sibling is its 5th
    await fail(input, 4)
    expect(await findLock(phoneIdKey(input))).toBeNull()
    await fail(sibling)
    expect(await findLock(phoneIdKey(sibling))).not.toBeNull()
    // The audit log keeps every failure
    const where = { action: 'login_failed', ipAddress: input.ipAddress }
    expect(await db.auditLog.count({ where })).toBe(13)
  })

  it('removes the lock of the phone + ID after an admin reset', async () => {
    const input = person()
    await fail(input, 5)
    expect(await beginAttempt(input)).toBeNull()

    await db.$transaction((tx) => clearPhoneIdFailures(tx, input.phoneNumber, input.idNumberHmac))
    expect(await findLock(phoneIdKey(input))).toBeNull()
    expect(await countAttempts(input.phoneNumber)).toBe(0)
    expect(await beginAttempt(input)).not.toBeNull()
  })

  it('keeps existing locks of the phone and the IP, and attempts still being checked', async () => {
    const input = person()
    const pending = await begin(input)
    const lockedUntil = new Date(Date.now() + LOCK)
    const identifiers = [`phone:${input.phoneNumber}`, `ip:${input.ipAddress}`]
    await db.rateLimitLock.createMany({ data: identifiers.map((identifier) => ({ identifier, lockedUntil })) })

    await db.$transaction((tx) => clearPhoneIdFailures(tx, input.phoneNumber, input.idNumberHmac))
    expect(await db.rateLimitLock.count({ where: { identifier: { in: identifiers } } })).toBe(2)
    expect(await db.loginAttempt.count({ where: { id: pending.id, successful: null } })).toBe(1)
    expect(await beginAttempt(input)).toBeNull()
  })

  it('is undone when the login transaction fails, and the attempt can still fail', async () => {
    const input = person()
    await fail(input, 4)
    const attempt = await begin(input)
    const login = db.$transaction(async (tx) => {
      await succeedAttempt(tx, attempt)
      throw new Error('the account was deactivated')
    })
    await expect(login).rejects.toThrow('the account was deactivated')
    await failAttempt(attempt, null)
    expect(await findLock(phoneIdKey(input))).not.toBeNull()
  })

  it('never changes a result that is already saved', async () => {
    const failed = await begin(person())
    await failAttempt(failed, null)
    const late = db.$transaction((tx) => succeedAttempt(tx, failed))
    await expect(late).rejects.toMatchObject({ code: 'P2025' })
    await expect(failAttempt(await succeed(person()), null)).rejects.toMatchObject({ code: 'P2025' })
  })
})

describe('parallel requests', () => {
  // Every request is a wrong password whose check takes a while, and all start together
  async function countChecks(inputs: AttemptInput[]) {
    let checks = 0
    const results = await Promise.all(
      inputs.map(async (input) => {
        const attempt = await beginAttempt(input)
        if (!attempt) return 'blocked'
        checks += 1
        await sleep(100)
        await failAttempt(attempt, null)
        return 'checked'
      })
    )
    expect(results.filter((result) => result === 'checked')).toHaveLength(checks)
    return checks
  }

  const repeat = (times: number, make: () => AttemptInput) => Array.from({ length: times }, make)

  it.each([
    ['5 of 20 for one phone + ID', 5, 20, 'phone_id', () => person()],
    ['20 of 40 for one phone', 20, 40, 'phone', ({ phoneNumber }) => person({ phoneNumber })],
    ['50 of 80 for one IP', 50, 80, 'ip', ({ ipAddress }) => person({ ipAddress })],
  ] as [string, number, number, string, (shared: AttemptInput) => AttemptInput][])(
    'check exactly %s, with one lock',
    async (_case, max, requests, tier, make) => {
      const shared = person()
      const same = make(shared)
      const inputs = repeat(requests, () => (tier === 'phone_id' ? same : make(shared)))
      expect(await countChecks(inputs)).toBe(max)

      const phones = [...new Set(inputs.map((input) => input.phoneNumber))]
      const attempts = await db.loginAttempt.findMany({ where: { phoneNumber: { in: phones } } })
      expect(attempts).toHaveLength(max)
      expect(attempts.every((attempt) => attempt.successful === false)).toBe(true)

      const ips = [...new Set(inputs.map((input) => input.ipAddress!))]
      const where = { ipAddress: { in: ips }, action: 'login_rate_limited' }
      expect(await db.auditLog.findMany({ where })).toMatchObject([{ details: { tier } }])
      expect(await countChecks(inputs)).toBe(0)
    }
  )

  it('are blocked by a lock that is created while they wait', async () => {
    const input = person()
    const identifier = `phone:${input.phoneNumber}`
    let waiting!: ReturnType<typeof beginAttempt>
    await db.$transaction(async (tx) => {
      await waitForKeys(tx, [identifier])
      waiting = beginAttempt(input)
      await sleep(50)
      await tx.rateLimitLock.create({ data: { identifier, lockedUntil: new Date(Date.now() + LOCK) } })
    })
    expect(await waiting).toBeNull()
    expect(await countAttempts(input.phoneNumber)).toBe(0)
  })

  it('never deadlock when phones, IDs, IPs and results are mixed', async () => {
    const people = await Promise.all(
      Array.from({ length: 6 }, async (_, i) => {
        // 2 phones, 2 IPs and 6 users, shared in different combinations
        const input = person({ phoneNumber: `059900100${i % 2}`, ipAddress: `10.9.9.${i % 3 % 2}` })
        const { id } = await db.user.create({
          data: {
            fullName: 'مستخدم تجريبي',
            phoneNumber: input.phoneNumber,
            idNumberHmac: input.idNumberHmac,
            idNumberLast4: '0000',
            role: 'STUDENT',
          },
        })
        return { input, id }
      })
    )
    const changeUser = (id: string) => ({ where: { id }, data: { fullName: 'مستخدم آخر' } })

    let done = 0
    await Promise.all(
      Array.from({ length: 120 }, async (_, i) => {
        const { input, id } = people[i % 6]
        const admin = people[(i + 1) % 6]
        if (i % 4 === 3) {
          // A login reset by an admin
          await db.$transaction(async (tx) => {
            await clearPhoneIdFailures(tx, input.phoneNumber, input.idNumberHmac)
            await tx.user.update(changeUser(id))
            await recordAuditLog(tx, admin.id, 'password_reset', {}, admin.input.ipAddress)
          })
        } else {
          const attempt = await beginAttempt(input)
          if (attempt && i % 4 === 0) {
            await db.$transaction(async (tx) => {
              await succeedAttempt(tx, attempt)
              await tx.user.update(changeUser(id))
            })
          } else if (attempt) {
            await failAttempt(attempt, id)
          }
        }
        done += 1
      })
    )
    expect(done).toBe(120)
    const phones = people.map(({ input }) => input.phoneNumber)
    const where = { phoneNumber: { in: phones }, successful: null }
    expect(await db.loginAttempt.count({ where })).toBe(0)
  })
})

describe('when the database cannot answer', () => {
  it('refuses the attempt, also when all connections are waiting', async () => {
    const { phoneNumber } = person()
    const stuck = Array.from({ length: 14 }, () => person({ phoneNumber }))
    const start = performance.now()

    // One transaction keeps the key of the phone, as if its server had stopped responding
    const results = await db.$transaction(async (tx) => {
      await waitForKeys(tx, [`phone:${phoneNumber}`])
      return Promise.allSettled(stuck.map((input) => beginAttempt(input)))
    })
    expect(results.map((result) => result.status)).toEqual(stuck.map(() => 'rejected'))
    expect(performance.now() - start).toBeLessThan(9_000)
    output.push(...results)

    expect(await countAttempts(phoneNumber)).toBe(0)
    expect(await beginAttempt(stuck[0])).not.toBeNull()
  }, 15_000)

  it('refuses the attempt when there is no connection', async () => {
    const { db: current } = globalThis as { db?: unknown }
    vi.resetModules()
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost:1/alakademia_test')
    Object.assign(globalThis, { db: undefined })
    try {
      const offline = await import('@/lib/auth')
      await expect(offline.beginAttempt(person())).rejects.toThrow()
    } finally {
      Object.assign(globalThis, { db: current })
      vi.unstubAllEnvs()
    }
  })
})

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in audit entries or in the output', async () => {
  expect(await db.auditLog.count({ where: { action: 'login_rate_limited' } })).toBeGreaterThan(5)
  await expectNoSecrets(output, { idNumbers })
})
