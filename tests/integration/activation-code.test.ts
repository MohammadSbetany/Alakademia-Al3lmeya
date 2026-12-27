import * as argon2 from '@node-rs/argon2'
import * as crypto from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkActivationCode, issueActivationCode } from '@/lib/auth'
import { db } from '@/lib/db'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'

// The real functions, with their calls recorded
vi.mock('@node-rs/argon2', { spy: true })
vi.mock('node:crypto', async (importOriginal) => {
  const original = await importOriginal<typeof crypto>()
  return { ...original, randomInt: vi.fn(original.randomInt) }
})

const DAY = 24 * 60 * 60 * 1000
const INCORRECT = { valid: false, reason: 'incorrect' }
const EXPIRED = { valid: false, reason: 'expired' }

const codes: string[] = []
let count = 0

async function createUser() {
  count += 1
  const { id } = await db.user.create({
    data: {
      fullName: 'مستخدم تجريبي',
      phoneNumber: '0599000000',
      idNumberHmac: `hmac-${count}`,
      idNumberLast4: '0000',
      role: 'STUDENT',
    },
  })
  return id
}

async function issue(userId: string) {
  const code = await db.$transaction((tx) => issueActivationCode(tx, userId))
  codes.push(code)
  return code
}

const wrong = (code: string) => (code === '000000' ? '000001' : '000000')
const savedCodes = (userId: string) =>
  db.activationCode.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })

// Only the date is replaced: timers and the database keep running normally
function setTime(time: number) {
  vi.useFakeTimers({ toFake: ['Date'], now: time })
}

let output: unknown[]

beforeAll(() => {
  output = captureOutput()
})

beforeEach(() => {
  vi.mocked(argon2.verify).mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

afterAll(() => {
  vi.restoreAllMocks()
})

describe('a new activation code', () => {
  it('has 6 digits, is saved only as a hash, and is valid for 7 days', async () => {
    const now = Date.now()
    setTime(now)
    const userId = await createUser()
    const code = await issue(userId)
    expect(code).toMatch(/^[0-9]{6}$/)

    const [saved, ...others] = await savedCodes(userId)
    expect(others).toEqual([])
    expect(saved).toMatchObject({
      createdAt: new Date(now),
      expiresAt: new Date(now + 7 * DAY),
      usedAt: null,
      cancelledAt: null,
      attempts: 0,
    })
    expect(saved.codeHash).toMatch(/^\$argon2id\$/)
    expect(JSON.stringify(saved)).not.toContain(code)
  })

  it('is a random number up to 999999, and keeps the zeros at its start', async () => {
    const userId = await createUser()
    vi.mocked(crypto.randomInt).mockImplementationOnce(() => 42)
    const code = await issue(userId)
    expect(code).toBe('000042')
    expect(crypto.randomInt).toHaveBeenLastCalledWith(1_000_000)
    expect(await checkActivationCode(userId, '42')).toEqual(INCORRECT)
    expect(await checkActivationCode(userId, code)).toMatchObject({ valid: true })

    const issued = []
    for (let i = 0; i < 20; i++) issued.push(await issue(userId))
    expect(new Set(issued).size).toBeGreaterThan(15)
  })

  it('cancels the older codes of the same user only', async () => {
    const [userId, other] = [await createUser(), await createUser()]
    const [first, others] = [await issue(userId), await issue(other)]
    const second = await issue(userId)

    const [old, open] = await savedCodes(userId)
    expect(old).toMatchObject({ cancelledAt: open.createdAt, usedAt: null })
    expect(open).toMatchObject({ cancelledAt: null, usedAt: null })
    if (first !== second) expect(await checkActivationCode(userId, first)).toEqual(INCORRECT)
    expect(await checkActivationCode(userId, second)).toEqual({ valid: true, codeId: open.id })
    expect(await checkActivationCode(other, others)).toMatchObject({ valid: true })
  })

  it('does not change a code that was used', async () => {
    const userId = await createUser()
    await issue(userId)
    const usedAt = new Date()
    await db.activationCode.updateMany({ where: { userId }, data: { usedAt } })
    await issue(userId)
    expect((await savedCodes(userId))[0]).toMatchObject({ usedAt, cancelledAt: null })
  })

  it('leaves only one open code when many are made at the same moment', async () => {
    const userId = await createUser()
    await Promise.all(Array.from({ length: 8 }, () => issue(userId)))
    expect(await db.activationCode.count({ where: { userId } })).toBe(8)
    expect(await db.activationCode.count({ where: { userId, cancelledAt: null } })).toBe(1)
  })

  it('waits for a code that is made at the same moment but not saved yet', async () => {
    const userId = await createUser()
    let second!: Promise<string>
    await db.$transaction(async (tx) => {
      codes.push(await issueActivationCode(tx, userId))
      second = issue(userId)
      await sleep(300)
    })
    const code = await second
    expect(await db.activationCode.count({ where: { userId, cancelledAt: null } })).toBe(1)
    expect(await checkActivationCode(userId, code)).toMatchObject({ valid: true })
  })

  it('is not saved when the transaction fails, and the older one stays', async () => {
    const userId = await createUser()
    const old = await issue(userId)
    const reset = db.$transaction(async (tx) => {
      codes.push(await issueActivationCode(tx, userId))
      throw new Error('the reset failed')
    })
    await expect(reset).rejects.toThrow('the reset failed')
    expect(await savedCodes(userId)).toHaveLength(1)
    expect(await checkActivationCode(userId, old)).toMatchObject({ valid: true })
  })
})

describe('checking a code', () => {
  it('accepts Arabic and Persian digits', async () => {
    const userId = await createUser()
    const code = await issue(userId)
    const typed = (zero: number) => code.replace(/\d/g, (digit) => String.fromCharCode(zero + Number(digit)))
    expect(await checkActivationCode(userId, typed(0x660))).toMatchObject({ valid: true })
    expect(await checkActivationCode(userId, typed(0x6f0))).toMatchObject({ valid: true })
  })

  it.each(['', ' ', 'abcdef', '12345', '1234567', '1'.repeat(100_000)])('refuses other text (%#)', async (typed) => {
    const userId = await createUser()
    await issue(userId)
    expect(await checkActivationCode(userId, typed)).toEqual(INCORRECT)
    expect((await savedCodes(userId))[0].attempts).toBe(1)
  })

  it('ends the code with the 5th wrong try', async () => {
    const [userId, other] = [await createUser(), await createUser()]
    const [code, others] = [await issue(userId), await issue(other)]
    for (let i = 1; i <= 5; i++) {
      expect(await checkActivationCode(userId, wrong(code))).toEqual(INCORRECT)
      expect((await savedCodes(userId))[0].attempts).toBe(i)
    }
    expect(await checkActivationCode(userId, code)).toEqual(INCORRECT)
    expect((await savedCodes(userId))[0]).toMatchObject({ attempts: 5, usedAt: null, cancelledAt: null })

    expect(await checkActivationCode(other, others)).toMatchObject({ valid: true })
    expect(await checkActivationCode(userId, await issue(userId))).toMatchObject({ valid: true })
  })

  it('still accepts the code after 4 wrong tries', async () => {
    const userId = await createUser()
    const code = await issue(userId)
    for (let i = 0; i < 4; i++) await checkActivationCode(userId, wrong(code))
    expect(await checkActivationCode(userId, code)).toMatchObject({ valid: true })
  })

  it('compares the code at most 5 times when 30 tries arrive in parallel', async () => {
    const userId = await createUser()
    const code = await issue(userId)
    const { codeHash } = (await savedCodes(userId))[0]
    const results = await Promise.all(
      Array.from({ length: 30 }, () => checkActivationCode(userId, wrong(code)))
    )
    expect(results).toEqual(results.map(() => INCORRECT))
    const hashes = vi.mocked(argon2.verify).mock.calls.map(([hash]) => hash)
    expect(hashes.filter((hash) => hash === codeHash)).toHaveLength(5)
    // The others ran the dummy check
    expect(hashes).toHaveLength(30)
    expect((await savedCodes(userId))[0].attempts).toBe(5)
    expect(await checkActivationCode(userId, code)).toEqual(INCORRECT)
  })

  it('says that a code has expired only when the code is right', async () => {
    const userId = await createUser()
    const start = Date.now()
    setTime(start)
    const code = await issue(userId)
    setTime(start + 7 * DAY - 1)
    expect(await checkActivationCode(userId, code)).toMatchObject({ valid: true })
    setTime(start + 7 * DAY)
    expect(await checkActivationCode(userId, wrong(code))).toEqual(INCORRECT)
    expect(await checkActivationCode(userId, code)).toEqual(EXPIRED)
  })

  it('does the same work with no user, no code, and a used or cancelled code', async () => {
    const [none, used, cancelled] = [await createUser(), await createUser(), await createUser()]
    const usedCode = await issue(used)
    await db.activationCode.updateMany({ where: { userId: used }, data: { usedAt: new Date() } })
    const cancelledCode = await issue(cancelled)
    await db.activationCode.updateMany({ where: { userId: cancelled }, data: { cancelledAt: new Date() } })

    const cases = [[null, '123456'], [none, '123456'], [used, usedCode], [cancelled, cancelledCode]] as const
    for (const [userId, code] of cases) {
      vi.mocked(argon2.verify).mockClear()
      expect(await checkActivationCode(userId, code)).toEqual(INCORRECT)
      expect(argon2.verify).toHaveBeenCalledOnce()
    }
  })
})

// Last, so it searches everything that the tests above wrote
it('leaves no codes in the output', async () => {
  await expectNoSecrets(output, { codes })
})
