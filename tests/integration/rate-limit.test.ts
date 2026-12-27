import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  beginAttempt,
  clearPhoneIdFailures,
  failAttempt,
  hashPassword,
  succeedAttempt,
  verifyPassword,
  type AttemptInput,
} from '@/lib/auth'
import { recordAuditLog } from '@/lib/audit'
import { db } from '@/lib/db'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import { computeIdNumberHmac } from '@/lib/security'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'

const MINUTE = 60_000
const LOCK = 15 * MINUTE

const STARTED = { success: true }
const LOCKED = { success: false, error: 'auth.rateLimited' }
const BUSY = { success: false, error: 'auth.busy' }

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
  const result = await beginAttempt(input)
  if (!result.success) throw new Error(`the attempt was refused: ${result.error}`)
  return result.data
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
    expect(await beginAttempt(input)).toEqual(BUSY)
  })
})

describe('the four limits', () => {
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
    expect(await beginAttempt(input)).toEqual(LOCKED)
    expect(await lockEntries(input.ipAddress)).toMatchObject([
      { userId: null, details: { tier: 'phone_id', attemptType: 'login' } },
    ])

    // Another ID with the same phone, and the same ID with another phone, are not locked
    expect(await beginAttempt(person({ phoneNumber: input.phoneNumber }))).toMatchObject(STARTED)
    expect(await beginAttempt(person({ idNumberHmac: input.idNumberHmac }))).toMatchObject(STARTED)
  })

  it('locks the phone when the 20th failure is recorded, with any ID and IP', async () => {
    const { phoneNumber } = person()
    for (let i = 0; i < 19; i++) await fail(person({ phoneNumber }))
    expect(await findLock(`phone:${phoneNumber}`)).toBeNull()

    const last = person({ phoneNumber })
    await fail(last)
    expect(await findLock(`phone:${phoneNumber}`)).not.toBeNull()
    expect(await lockEntries(last.ipAddress)).toMatchObject([{ details: { tier: 'phone' } }])
    expect(await beginAttempt(person({ phoneNumber }))).toEqual(LOCKED)
    expect(await beginAttempt(person())).toMatchObject(STARTED)
  })

  it('locks the ID number when the 20th failure is recorded, with any phone and IP', async () => {
    const { idNumberHmac } = person()
    for (let i = 0; i < 19; i++) await fail(person({ idNumberHmac }))
    expect(await findLock(`id:${idNumberHmac}`)).toBeNull()

    const last = person({ idNumberHmac })
    await fail(last)
    expect(await findLock(`id:${idNumberHmac}`)).not.toBeNull()
    // Exactly this: the audit log must not contain the HMAC
    expect((await lockEntries(last.ipAddress)).map(({ details }) => details)).toEqual([
      { tier: 'id_number', attemptType: 'login' },
    ])
    expect(await beginAttempt(person({ idNumberHmac }))).toEqual(LOCKED)
    // The phones that were tried are free for other ID numbers
    expect(await beginAttempt(person({ phoneNumber: last.phoneNumber }))).toMatchObject(STARTED)
  })

  it('locks the IP when the 200th failure is recorded, with any phone and ID', async () => {
    const { ipAddress } = person()
    for (let i = 0; i < 199; i++) await fail(person({ ipAddress }))
    expect(await findLock(`ip:${ipAddress}`)).toBeNull()

    await fail(person({ ipAddress }))
    expect(await findLock(`ip:${ipAddress}`)).not.toBeNull()
    expect(await lockEntries(ipAddress)).toMatchObject([{ details: { tier: 'ip' } }])
    expect(await beginAttempt(person({ ipAddress }))).toEqual(LOCKED)
    expect(await beginAttempt(person())).toMatchObject(STARTED)
  })

  it('counts and locks IPv6 by its /64 network, and the audit log keeps the full address', async () => {
    const last = '2001:db8:1:2:ffff::200'
    for (let i = 1; i < 200; i++) await fail(person({ ipAddress: `2001:db8:1:2::${i}` }))
    expect(await findLock('ip:2001:db8:1:2::/64')).toBeNull()

    await fail(person({ ipAddress: last }))
    expect(await findLock('ip:2001:db8:1:2::/64')).not.toBeNull()
    expect(await lockEntries(last)).toMatchObject([{ details: { tier: 'ip' } }])
    expect(await db.auditLog.count({ where: { action: 'login_failed', ipAddress: last } })).toBe(1)
    expect(await db.loginAttempt.count({ where: { ipAddress: '2001:db8:1:2::/64' } })).toBe(200)

    expect(await beginAttempt(person({ ipAddress: '2001:db8:1:2:a:b:c:d' }))).toEqual(LOCKED)
    expect(await beginAttempt(person({ ipAddress: '2001:db8:1:3::1' }))).toMatchObject(STARTED)
  })

  it('counts login and activation together', async () => {
    const input = person()
    await fail(input, 3)
    await fail({ ...input, attemptType: 'activation' }, 2)
    expect(await beginAttempt(input)).toEqual(LOCKED)
    expect(await beginAttempt({ ...input, attemptType: 'activation' })).toEqual(LOCKED)
  })

  it('skips only the IP limit when there is no trusted IP', async () => {
    for (let i = 0; i < 201; i++) await fail(person({ ipAddress: null }))
    expect(await beginAttempt(person({ ipAddress: null }))).toMatchObject(STARTED)
    expect(await db.rateLimitLock.count({ where: { identifier: { startsWith: 'ip:null' } } })).toBe(0)

    const input = person({ ipAddress: null })
    await fail(input, 5)
    expect(await beginAttempt(input)).toEqual(LOCKED)

    const { phoneNumber } = person()
    for (let i = 0; i < 20; i++) await fail(person({ phoneNumber, ipAddress: null }))
    expect(await beginAttempt(person({ phoneNumber, ipAddress: null }))).toEqual(LOCKED)

    const { idNumberHmac } = person()
    for (let i = 0; i < 20; i++) await fail(person({ idNumberHmac, ipAddress: null }))
    expect(await beginAttempt(person({ idNumberHmac, ipAddress: null }))).toEqual(LOCKED)
  })
})

describe('what is counted', () => {
  it('does not record or count blocked requests', async () => {
    const input = person()
    await fail(input, 5)
    const lock = await findLock(phoneIdKey(input))
    const entries = await db.auditLog.count()

    for (let i = 0; i < 20; i++) expect(await beginAttempt(input)).toEqual(LOCKED)
    expect(await countAttempts(input.phoneNumber)).toBe(5)
    expect(await db.auditLog.count()).toBe(entries)
    expect(await findLock(phoneIdKey(input))).toEqual(lock)
    // 25 requests, but only 5 count for the phone
    expect(await beginAttempt(person({ phoneNumber: input.phoneNumber }))).toMatchObject(STARTED)
  })

  it('counts attempts that are still being checked, without a lock or an audit entry', async () => {
    const input = person()
    const start = Date.now()
    setTime(start)
    await fail(input, 2)
    for (let i = 0; i < 3; i++) await begin(input)
    expect(await beginAttempt(input)).toEqual(BUSY)
    expect(await countAttempts(input.phoneNumber)).toBe(5)
    expect(await findLock(phoneIdKey(input))).toBeNull()
    expect(await lockEntries(input.ipAddress)).toEqual([])

    // If the server stopped during these checks, they count for only 1 minute
    setTime(start + MINUTE - 1)
    expect(await beginAttempt(input)).toEqual(BUSY)
    setTime(start + MINUTE)
    // The 2 failures still count, so the third one from now is the fifth
    await fail(input, 2)
    expect(await findLock(phoneIdKey(input))).toBeNull()
    await fail(input)
    expect(await beginAttempt(input)).toEqual(LOCKED)
  }, 15_000)

  it('counts a result that comes after more than 1 minute like any other', async () => {
    const [failing, succeeding] = [person(), person()]
    const start = Date.now()
    setTime(start)
    const slowFailures = await Promise.all(Array.from({ length: 5 }, () => begin(failing)))
    const slowSuccess = await begin(succeeding)

    setTime(start + 2 * MINUTE)
    for (const attempt of slowFailures.slice(1)) await failAttempt(attempt, null)
    expect(await findLock(phoneIdKey(failing))).toBeNull()
    await failAttempt(slowFailures[0], null)
    expect((await findLock(phoneIdKey(failing)))?.lockedUntil).toEqual(new Date(start + 2 * MINUTE + LOCK))
    expect(await beginAttempt(failing)).toEqual(LOCKED)

    await fail(succeeding, 4)
    await db.$transaction((tx) => succeedAttempt(tx, slowSuccess))
    await fail(succeeding, 4)
    expect(await findLock(phoneIdKey(succeeding))).toBeNull()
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
    expect(await beginAttempt(before)).toEqual(LOCKED)

    setTime(start + LOCK)
    await fail(after)
    expect(await findLock(phoneIdKey(after))).toBeNull()
    expect(await beginAttempt(after)).toMatchObject(STARTED)
  })

  it('end the lock exactly 15 minutes after the failure that created it', async () => {
    const input = person()
    const start = Date.now()
    setTime(start)
    await fail(input, 5)

    setTime(start + LOCK - 1)
    expect(await beginAttempt(input)).toEqual(LOCKED)

    // All 5 attempts are free again, and the next lock has its own audit entry
    setTime(start + LOCK)
    await fail(input, 4)
    expect(await lockEntries(input.ipAddress)).toHaveLength(1)
    await fail(input)
    expect((await findLock(phoneIdKey(input)))?.lockedUntil).toEqual(new Date(start + 2 * LOCK))
    expect(await lockEntries(input.ipAddress)).toHaveLength(2)
    expect(await beginAttempt(input)).toEqual(LOCKED)
  })

  it('also work for the phone, the ID number and the IP', async () => {
    const start = Date.now()
    const { phoneNumber, idNumberHmac, ipAddress } = person()
    const sameId = () => person({ idNumberHmac })
    const samePhone = () => person({ phoneNumber })
    const sameIp = () => person({ ipAddress })
    setTime(start)
    for (let i = 0; i < 20; i++) await fail(samePhone())
    for (let i = 0; i < 20; i++) await fail(sameId())
    for (let i = 0; i < 200; i++) await fail(sameIp())

    setTime(start + LOCK - 1)
    expect(await beginAttempt(samePhone())).toEqual(LOCKED)
    expect(await beginAttempt(sameId())).toEqual(LOCKED)
    expect(await beginAttempt(sameIp())).toEqual(LOCKED)
    setTime(start + LOCK)
    expect(await beginAttempt(samePhone())).toMatchObject(STARTED)
    expect(await beginAttempt(sameId())).toMatchObject(STARTED)
    expect(await beginAttempt(sameIp())).toMatchObject(STARTED)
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
    expect(await beginAttempt(input)).toEqual(LOCKED)

    await db.$transaction((tx) => clearPhoneIdFailures(tx, input.phoneNumber, input.idNumberHmac))
    expect(await findLock(phoneIdKey(input))).toBeNull()
    expect(await countAttempts(input.phoneNumber)).toBe(0)
    expect(await beginAttempt(input)).toMatchObject(STARTED)
  })

  it('keeps existing locks of the phone, the ID number and the IP, and attempts still being checked', async () => {
    const input = person()
    const pending = await begin(input)
    const lockedUntil = new Date(Date.now() + LOCK)
    const identifiers = [`phone:${input.phoneNumber}`, `id:${input.idNumberHmac}`, `ip:${input.ipAddress}`]
    await db.rateLimitLock.createMany({ data: identifiers.map((identifier) => ({ identifier, lockedUntil })) })

    await db.$transaction((tx) => clearPhoneIdFailures(tx, input.phoneNumber, input.idNumberHmac))
    expect(await db.rateLimitLock.count({ where: { identifier: { in: identifiers } } })).toBe(3)
    expect(await db.loginAttempt.count({ where: { id: pending.id, successful: null } })).toBe(1)
    expect(await beginAttempt(input)).toEqual(LOCKED)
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
        const result = await beginAttempt(input)
        if (!result.success) return result.error
        checks += 1
        await sleep(100)
        await failAttempt(result.data, null)
        return 'checked'
      })
    )
    // The others waited, and then saw the lock
    expect(results.filter((result) => result === 'auth.busy')).toEqual([])
    expect(results.filter((result) => result === 'checked')).toHaveLength(checks)
    return checks
  }

  const repeat = (times: number, make: () => AttemptInput) => Array.from({ length: times }, make)

  it.each([
    ['5 of 20 for one phone + ID', 5, 20, 'phone_id', () => person()],
    ['20 of 40 for one phone', 20, 40, 'phone', ({ phoneNumber }) => person({ phoneNumber })],
    ['20 of 40 for one ID number', 20, 40, 'id_number', ({ idNumberHmac }) => person({ idNumberHmac })],
    ['200 of 260 for one IP', 200, 260, 'ip', ({ ipAddress }) => person({ ipAddress })],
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
    expect(await waiting).toEqual(LOCKED)
    expect(await countAttempts(input.phoneNumber)).toBe(0)
  })

  it('never deadlock when each phone is tried with each ID number', async () => {
    const [first, second, third] = [person(), person(), person()]
    const pairs = [first, second, third].flatMap(({ phoneNumber }) =>
      [third, first, second].map(({ idNumberHmac, ipAddress }) => person({ phoneNumber, idNumberHmac, ipAddress }))
    )
    // 4 of each pair: 12 for each phone and each ID number, so no limit is reached
    const inputs = Array.from({ length: 36 }, (_, i) => pairs[(i * 5) % 9])
    await Promise.all(inputs.map((input) => fail(input)))
    const phones = pairs.map(({ phoneNumber }) => phoneNumber)
    expect(await db.loginAttempt.count({ where: { phoneNumber: { in: phones }, successful: false } })).toBe(36)
  }, 15_000)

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
          const result = await beginAttempt(input)
          const attempt = result.success ? result.data : null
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

describe('attempts still being checked', () => {
  it('let 100 correct logins from one IP in at the same moment', async () => {
    const { ipAddress } = person()
    const hash = await hashPassword('the right password')
    const logins = Array.from({ length: 100 }, async () => {
      const attempt = await begin(person({ ipAddress }))
      expect(await verifyPassword(hash, 'the right password')).toBe(true)
      await db.$transaction((tx) => succeedAttempt(tx, attempt))
    })
    await Promise.all(logins)
    expect(await db.loginAttempt.count({ where: { ipAddress, successful: true } })).toBe(100)
    expect(await findLock(`ip:${ipAddress}`)).toBeNull()
  }, 15_000)

  it('give busy for the phone and the IP too, also with some failures', async () => {
    const { phoneNumber, ipAddress } = person()
    for (let i = 0; i < 9; i++) await fail(person({ phoneNumber }))
    for (let i = 0; i < 11; i++) await begin(person({ phoneNumber }))
    for (let i = 0; i < 199; i++) await fail(person({ ipAddress }))
    await begin(person({ ipAddress }))

    const waiting = [person({ phoneNumber }), person({ ipAddress })]
    expect(await Promise.all(waiting.map((input) => beginAttempt(input)))).toEqual([BUSY, BUSY])
    expect(await db.loginAttempt.count({ where: { phoneNumber: waiting[1].phoneNumber } })).toBe(0)
    expect(await countAttempts(phoneNumber)).toBe(20)
    expect(await findLock(`phone:${phoneNumber}`)).toBeNull()
    expect(await findLock(`ip:${ipAddress}`)).toBeNull()
  }, 15_000)

  it('give their place to a waiting attempt as soon as one succeeds', async () => {
    const input = person()
    await fail(input, 4)
    const checking = await begin(input)
    const waiting = beginAttempt(input)
    await sleep(200)
    await db.$transaction((tx) => succeedAttempt(tx, checking))
    expect(await waiting).toMatchObject(STARTED)
  })

  it('give the lockout answer to a waiting attempt when one fails', async () => {
    const input = person()
    await fail(input, 4)
    const checking = await begin(input)
    const waiting = beginAttempt(input)
    await sleep(200)
    await failAttempt(checking, null)
    expect(await waiting).toEqual(LOCKED)
  })

  it('keep no database connection while others wait for them', async () => {
    const input = person()
    for (let i = 0; i < 5; i++) await begin(input)
    // More than the 10 connections of the pool
    const waiting = Promise.all(Array.from({ length: 30 }, () => beginAttempt(input)))
    await sleep(1_000)
    const start = performance.now()
    await db.user.count()
    expect(performance.now() - start).toBeLessThan(500)
    expect(new Set((await waiting).map((result) => !result.success && result.error))).toEqual(new Set(['auth.busy']))
  }, 15_000)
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
    expect(await beginAttempt(stuck[0])).toMatchObject(STARTED)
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
