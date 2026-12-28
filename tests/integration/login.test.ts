import { clearCookies, redirectOf, setCookieHeader } from './setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import type { Role } from '@/generated/prisma/client'
import {
  deactivateAccount, reactivateAccount, readAccountSearch, readOfferingSearch, saveAccountSearch, saveOfferingSearch,
} from '@/lib/accounts'
import { beginAttempt, dashboardPath, failAttempt, readSessionCookie, validateSession, type AuthError } from '@/lib/auth'
import { db } from '@/lib/db'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import * as users from '@/lib/db/queries/users'
import { readQuestionSearch, saveQuestionSearch } from '@/lib/question-bank'
import { computeIdNumberHmac } from '@/lib/security'
import { waitingForLocks } from './setup/locks'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'
import { ownerDb } from './setup/owner-db'
import { arabicDigits, comeFrom, createUser, formData, idNumbers, newPerson, persianDigits, type Person } from './setup/people'

// The real function, with its calls recorded
vi.mock('@/lib/db/queries/users', { spy: true })

const DAY = 24 * 60 * 60 * 1000

const INVALID = { success: false, error: 'auth.invalidCredentials' }
const INACTIVE = { success: false, error: 'auth.accountInactive' }
const LOCKED = { success: false, error: 'auth.rateLimited' }
const BUSY = { success: false, error: 'auth.busy' }

let output: unknown[]

async function member(options: Parameters<typeof createUser>[1] = {}) {
  const person = newPerson()
  return { person, user: await createUser(person, options) }
}

/** The same phone number with an ID number that nobody has */
const wrongId = (person: Person): Person => ({ ...person, idNumber: newPerson().idNumber })

/** Submits the form, and returns the error or where it redirects to */
async function submit(person: Person, changes: Record<string, string> = {}) {
  comeFrom(person.ipAddress)
  const { phoneNumber, idNumber } = person
  let answer: AuthError | string | null = null
  const path = await redirectOf(async () => {
    answer = await loginUser(null, formData({ phoneNumber, idNumber, ...changes }))
  })
  output.push(answer, path) // Answers and addresses must not contain secrets either
  return path ?? answer
}

const attemptsOf = (person: Person) =>
  db.loginAttempt.findMany({ where: { ipAddress: person.ipAddress }, orderBy: { attemptedAt: 'asc' } })
const entriesOf = (person: Person) =>
  db.auditLog.findMany({ where: { ipAddress: person.ipAddress }, orderBy: { createdAt: 'asc' } })
const sessionOf = (userId: string) => db.session.findUnique({ where: { userId } })
const currentUser = async () => validateSession((await readSessionCookie()) ?? '')
const newAdmin = async () => ({ id: (await createUser(newPerson(), { role: 'ADMIN' })).id, ipAddress: null })

beforeAll(() => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  output = captureOutput()
})

beforeEach(clearCookies)

afterEach(() => {
  vi.useRealTimers()
})

afterAll(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('a successful login', () => {
  it('forgets the searches of the person before, whose session ended without a logout', async () => {
    const { person: before } = await member({ role: 'ADMIN' })
    await submit(before)
    await saveAccountSearch('word')
    await saveOfferingSearch('o1', 'word')
    await saveQuestionSearch('admin', 'a', 'word')
    // A login that fails is not a new person
    await submit(wrongId(before))
    expect(await readAccountSearch()).toBe('word')

    const { person, user } = await member({ role: 'ADMIN' })
    await submit(person)
    expect([await readAccountSearch(), await readOfferingSearch('o1'), await readQuestionSearch('admin', 'a')]).toEqual(['', '', ''])
    expect((await currentUser())?.id).toBe(user.id)
  })

  it.each(['ADMIN', 'TEACHER', 'STUDENT'] as Role[])('lets the %s in immediately, also the first time', async (role) => {
    const { person, user } = await member({ role })
    expect(await submit(person)).toBe(dashboardPath(role))
    expect(await currentUser()).toEqual({ id: user.id, fullName: user.fullName, role })
    expect(await attemptsOf(person)).toMatchObject([{ successful: true }])
    expect(await entriesOf(person)).toEqual([])
  })

  it.each([
    ['24 hours', {}, false, DAY],
    ['30 days with remember me', { rememberMe: 'on' }, true, 30 * DAY],
  ])('lasts %s', async (_case, changes, rememberMe, length) => {
    const { person, user } = await member()
    const now = Date.now()
    vi.useFakeTimers({ toFake: ['Date'], now })
    expect(await submit(person, changes as Record<string, string>)).toBe('/student/dashboard')
    expect(await sessionOf(user.id)).toMatchObject({
      expiresAt: new Date(now + length),
      rememberMe,
      ipAddress: person.ipAddress,
    })
    expect(setCookieHeader()).toContain(`Max-Age=${length / 1000}`)
  })

  it.each([
    ['another phone format', (text: string) => text.replace(/^05/, '+970 5')],
    ['Arabic digits', arabicDigits],
    ['Persian digits', persianDigits],
  ])('accepts %s', async (_case, type) => {
    const { person, user } = await member()
    const typed = { phoneNumber: type(person.phoneNumber), idNumber: ` ${type(person.idNumber)} ` }
    expect(typed.phoneNumber).not.toBe(person.phoneNumber)
    expect(await submit(person, typed)).toBe('/student/dashboard')
    expect((await currentUser())?.id).toBe(user.id)
  })

  it('finds a person with a phone number of another country and a passport, in every way to type them', async () => {
    const person = newPerson({ phoneNumber: '+962791234567', idNumber: 'KB1234567' })
    const user = await createUser(person)
    expect(user.idNumberLast4).toBe('4567')
    for (const [phoneNumber, idNumber] of [
      ['+962791234567', 'KB1234567'],
      ['+٩٦٢ ٧٩ ١٢٣-٤٥٦٧', ' kb ١٢٣٤٥٦٧ '],
      ['\u202a+962 (79) 123 4567\u202c', 'Kb-1234567'],
    ]) {
      expect(await submit(person, { phoneNumber, idNumber })).toBe('/student/dashboard')
      expect((await currentUser())?.id).toBe(user.id)
    }
    // The same number without the letters belongs to nobody
    expect(await submit(person, { idNumber: '1234567' })).toEqual(INVALID)
    expect(await submit(person, { phoneNumber: '+962791234568' })).toEqual(INVALID)
  })

  it('finds the right person when two share a phone', async () => {
    const first = await member()
    const person = newPerson({ phoneNumber: first.person.phoneNumber })
    const second = await createUser(person, { role: 'TEACHER' })
    expect(await submit(person)).toBe('/teacher/dashboard')
    expect((await currentUser())?.id).toBe(second.id)
    expect(await sessionOf(first.user.id)).toBeNull()
    expect(await submit(first.person)).toBe('/student/dashboard')
    expect((await currentUser())?.id).toBe(first.user.id)
  })

  it('clears the failures', async () => {
    const { person, user } = await member({ deactivated: true })
    const admin = await newAdmin()
    for (let i = 0; i < 4; i++) expect(await submit(person)).toEqual(INACTIVE)
    await reactivateAccount(admin, user.id)
    expect(await submit(person)).toBe('/student/dashboard')
    expect((await attemptsOf(person)).map(({ successful }) => successful)).toEqual([true])
  })

  it('forgets the searches of the person before, whose session ended without a logout', async () => {
    const [offering, subject] = [randomUUID(), randomUUID()]
    await saveAccountSearch('0598887777')
    await saveOfferingSearch(offering, 'اسم طالب')
    await saveQuestionSearch('teacher', subject, 'نص سؤال')
    const { person } = await member()
    expect(await submit(person)).toBe('/student/dashboard')
    expect(await Promise.all([readAccountSearch(), readOfferingSearch(offering), readQuestionSearch('teacher', subject)])).toEqual(['', '', ''])
    expect(setCookieHeader()).not.toMatch(/0598887777|%D8/)
  })

  it('ends the first session of the same user', async () => {
    const { person, user } = await member()
    await submit(person, { rememberMe: 'on' })
    const first = (await readSessionCookie())!
    clearCookies()
    await submit(person)
    expect(await validateSession(first)).toBeNull()
    expect((await currentUser())?.id).toBe(user.id)
    expect(await sessionOf(user.id)).toMatchObject({ rememberMe: false })
  })
})

describe('a refused login', () => {
  it('gives the same answer and the same record when one number is right, or none', async () => {
    const [first, second, deactivated] = [await member(), await member(), await member({ deactivated: true })]
    const [unknown, visitor] = [newPerson(), newPerson()]
    const cases: Record<string, Person> = {
      'right phone, wrong ID': wrongId(first.person),
      'wrong phone, right ID': { ...first.person, phoneNumber: unknown.phoneNumber },
      'phone of one user, ID of another': { ...first.person, idNumber: second.person.idNumber },
      'both unknown': unknown,
      'phone of a deactivated account, wrong ID': wrongId(deactivated.person),
      'wrong phone, ID of a deactivated account': { ...deactivated.person, phoneNumber: unknown.phoneNumber },
    }
    for (const [name, { phoneNumber, idNumber }] of Object.entries(cases)) {
      const { ipAddress } = newPerson()
      const person = { phoneNumber, idNumber, ipAddress }
      expect(await submit(person), name).toEqual(INVALID)
      expect(await attemptsOf(person), name).toMatchObject([
        { successful: false, phoneNumber, idNumberHmac: computeIdNumberHmac(idNumber) },
      ])
      // The audit log does not say which number was right either
      const [entry, ...others] = await entriesOf(person)
      expect(others, name).toEqual([])
      expect(entry, name).toMatchObject({ action: 'login_failed', userId: null, details: {} })
      expect(entry.details, name).toEqual({})
      expect(setCookieHeader(), name).toBeNull()
    }
    expect(await db.session.count({ where: { userId: { in: [first.user.id, second.user.id] } } })).toBe(0)
    expect(await submit(visitor)).toEqual(INVALID)
  })

  it('says that the account is inactive only when both numbers are right', async () => {
    const { person, user } = await member({ deactivated: true })
    expect(await submit(wrongId(person))).toEqual(INVALID)
    expect(await submit(person)).toEqual(INACTIVE)
    expect(await attemptsOf(person)).toMatchObject([{ successful: false }, { successful: false }])
    expect(await entriesOf(person)).toMatchObject([{ userId: null }, { userId: user.id }])
    expect(await sessionOf(user.id)).toBeNull()
    expect(setCookieHeader()).toBeNull()
  })

  it.each([
    [{ phoneNumber: '0612345678' }, { success: false, error: 'account.phoneInvalid', field: 'phoneNumber' }],
    [{ phoneNumber: '0791234567' }, { success: false, error: 'account.phoneInvalid', field: 'phoneNumber' }],
    [{ phoneNumber: '00962791234567' }, { success: false, error: 'account.phoneInvalid', field: 'phoneNumber' }],
    [{ idNumber: '12345' }, { success: false, error: 'account.idNumberInvalid', field: 'idNumber' }],
    [{ idNumber: 'أب123456' }, { success: false, error: 'account.idNumberInvalid', field: 'idNumber' }],
    [{ idNumber: '' }, { success: false, error: 'account.idNumberInvalid', field: 'idNumber' }],
  ])('does not count a wrong format (%#)', async (changes, error) => {
    const { person } = await member()
    expect(await submit(person, changes as Record<string, string>)).toEqual(error)
    expect(await attemptsOf(person)).toEqual([])
    expect(await entriesOf(person)).toEqual([])
  })

  it('ignores fields that are not in the form', async () => {
    const { person } = await member({ deactivated: true })
    expect(await submit(person, { password: 'x', code: '123456', role: 'ADMIN', active: 'true' })).toEqual(INACTIVE)
  })

  it('is blocked after 5 failures, also with an active account and without an account', async () => {
    const { person, user } = await member({ deactivated: true })
    for (let i = 0; i < 5; i++) expect(await submit(person)).toEqual(INACTIVE)
    await reactivateAccount(await newAdmin(), user.id)
    const unknown = newPerson()
    for (let i = 0; i < 5; i++) expect(await submit(unknown)).toEqual(INVALID)

    for (const target of [person, unknown]) {
      vi.mocked(users.lockLoginUser).mockClear()
      expect(await submit(target)).toEqual(LOCKED)
      expect(users.lockLoginUser).not.toHaveBeenCalled()
      expect(await attemptsOf(target)).toHaveLength(5)
    }
    expect(await sessionOf(user.id)).toBeNull()

    const now = Date.now()
    vi.useFakeTimers({ toFake: ['Date'], now: now + 15 * 60_000 })
    expect(await submit(person)).toBe('/student/dashboard')
  })

  it('counts the failures of one number together, however it is typed', async () => {
    const person = newPerson({ phoneNumber: '+962791230000', idNumber: 'KC1234567' })
    await createUser(person, { deactivated: true })
    const ways = ['KC1234567', 'kc1234567', 'KC 123 4567', 'kc-1234567', 'KC١٢٣٤٥٦٧']
    for (const idNumber of ways) expect(await submit(person, { idNumber })).toEqual(INACTIVE)
    for (const idNumber of ways) expect(await submit(person, { idNumber, phoneNumber: '+962 79 123 0000' })).toEqual(LOCKED)
    expect(await attemptsOf(person)).toHaveLength(5)
    expect(new Set((await attemptsOf(person)).map(({ phoneNumber }) => phoneNumber))).toEqual(new Set(['+962791230000']))
  })

  it('is blocked for a phone after 20 wrong ID numbers, and for an ID number after 20 wrong phones', async () => {
    const [byPhone, byId, other] = [await member(), await member(), await member()]
    for (let i = 0; i < 20; i++) {
      const { ipAddress, idNumber, phoneNumber } = newPerson()
      expect(await submit({ ...byPhone.person, idNumber, ipAddress })).toEqual(INVALID)
      expect(await submit({ ...byId.person, phoneNumber, ipAddress })).toEqual(INVALID)
    }
    expect(await submit(byPhone.person)).toEqual(LOCKED)
    expect(await submit(byId.person)).toEqual(LOCKED)
    expect(await submit(other.person)).toBe('/student/dashboard')
  })
})

describe('other requests at the same moment', () => {
  it('look for the account at most 5 times out of 20', async () => {
    const person = wrongId((await member()).person)
    vi.mocked(users.lockLoginUser).mockClear()
    const answers = await Promise.all(Array.from({ length: 20 }, () => submit(person)))
    expect(answers.map((answer) => JSON.stringify(answer)).sort()).toEqual([
      ...Array(5).fill(JSON.stringify(INVALID)),
      ...Array(15).fill(JSON.stringify(LOCKED)),
    ])
    expect(users.lockLoginUser).toHaveBeenCalledTimes(5)
  })

  it('look for an ID number at most 20 times out of 40, each with another phone', async () => {
    const { person, user } = await member()
    vi.mocked(users.lockLoginUser).mockClear()
    const guesses = Array.from({ length: 40 }, () => ({ ...newPerson(), idNumber: person.idNumber }))
    const answers = await Promise.all(guesses.map((guess) => submit(guess)))
    expect(answers.filter((answer) => JSON.stringify(answer) === JSON.stringify(INVALID))).toHaveLength(20)
    expect(users.lockLoginUser).toHaveBeenCalledTimes(20)
    expect(await submit(person)).toEqual(LOCKED)
    expect(await sessionOf(user.id)).toBeNull()
  }, 15_000)

  it('give the busy message, the same with and without an account', async () => {
    const people = [(await member()).person, newPerson()]
    for (const { phoneNumber, idNumber, ipAddress } of people) {
      const idNumberHmac = computeIdNumberHmac(idNumber)
      for (let i = 0; i < 5; i++) await beginAttempt({ phoneNumber, idNumberHmac, ipAddress })
    }
    vi.mocked(users.lockLoginUser).mockClear()
    expect(await Promise.all(people.map((person) => submit(person)))).toEqual([BUSY, BUSY])
    expect(users.lockLoginUser).not.toHaveBeenCalled()
  }, 10_000)

  it('let one user in from many devices, and only the last session stays', async () => {
    const { person, user } = await member()
    const answers = await Promise.all(Array.from({ length: 5 }, () => submit(person)))
    expect(answers).toEqual(Array(5).fill('/student/dashboard'))
    expect(await db.session.count({ where: { userId: user.id } })).toBe(1)
  })

  it('wait for a deactivation that is not saved yet', async () => {
    const { person, user } = await member()
    let login!: ReturnType<typeof submit>
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { deactivatedAt: new Date() } })
      login = submit(person)
      await waitingForLocks(1)
    })
    expect(await login).toEqual(INACTIVE)
    expect(await sessionOf(user.id)).toBeNull()
    expect(setCookieHeader()).toBeNull()
    expect(await attemptsOf(person)).toMatchObject([{ successful: false }])
  })

  it('make a deactivation wait, which then ends the new session', async () => {
    const { person, user } = await member()
    const admin = await newAdmin()
    let login!: ReturnType<typeof submit>
    let change!: Promise<unknown>
    await db.$transaction(async (tx) => {
      // The login has locked the user, and waits here before it saves the session
      await tx.$executeRaw`LOCK TABLE sessions IN SHARE MODE`
      login = submit(person)
      await waitingForLocks(1)
      change = deactivateAccount(admin, user.id)
      await waitingForLocks(2)
    })
    expect(await login).toBe('/student/dashboard')
    expect(await change).toEqual({ success: true, data: null })
    expect(await sessionOf(user.id)).toBeNull()
  })

  it('make a failure with the same numbers wait, so the login does not delete it', async () => {
    const { person, user } = await member()
    const { phoneNumber, ipAddress } = person
    const begun = await beginAttempt({ phoneNumber, idNumberHmac: computeIdNumberHmac(person.idNumber), ipAddress })
    if (!begun.success) throw new Error(begun.error)
    let login!: ReturnType<typeof submit>
    let failure!: Promise<void>
    await db.$transaction(async (tx) => {
      // The login waits here for the row of the user
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${user.id}::uuid FOR UPDATE`
      login = submit(person)
      await waitingForLocks(1)
      failure = failAttempt(begun.data, null)
      await waitingForLocks(2)
    })
    await failure
    expect(await login).toBe('/student/dashboard')
    expect((await attemptsOf(person)).map(({ successful }) => successful)).toEqual([false, true])
  })

  it('leave database connections for the people who are already inside', async () => {
    const { person } = await member()
    let logins!: ReturnType<typeof submit>[]
    await db.$transaction(async (tx) => {
      await waitForKeys(tx, [`phone:${person.phoneNumber}`])
      logins = Array.from({ length: 20 }, () => submit(person))
      await waitingForLocks(4)
      // All ten were waiting here, and every page and exam with them
      const inside = db.session.count().then(() => 'answered')
      expect(await Promise.race([inside, ...logins])).toBe('answered')
    })
    // Those without a turn have one now
    expect((await Promise.all(logins)).filter((answer) => answer !== '/student/dashboard')).toEqual([])
  }, 15_000)

  it('leave no session next to a deactivation, and never deadlock', async () => {
    const members = await Promise.all(Array.from({ length: 15 }, () => member()))
    const admin = await newAdmin()
    await Promise.all(
      members.flatMap(({ person, user }, i) => [
        submit(person),
        submit(wrongId(person)),
        // At different moments of the login
        sleep(i * 4).then(() => deactivateAccount(admin, user.id)),
        submit(person),
      ])
    )
    const lines = output.filter((line) => String(line).startsWith('Login failed:'))
    expect(lines).toEqual([])
    const userIds = members.map(({ user }) => user.id)
    expect(await db.session.count({ where: { userId: { in: userIds } } })).toBe(0)
    const phones = members.map(({ person }) => person.phoneNumber)
    expect(await db.loginAttempt.count({ where: { phoneNumber: { in: phones }, successful: null } })).toBe(0)
  }, 15_000)
})

describe('when the database fails', () => {
  it('looks for no account, and says that the site is busy', async () => {
    const { person, user } = await member()
    const count = vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error(`no answer for ${person.idNumber}`))
    vi.mocked(users.lockLoginUser).mockClear()
    expect(await submit(person)).toEqual(BUSY)
    count.mockRestore()
    expect(users.lockLoginUser).not.toHaveBeenCalled()
    expect(await sessionOf(user.id)).toBeNull()
  })

  it('lets nobody in when the session cannot be saved, and keeps counting the attempt', async () => {
    const { person, user } = await member()
    await ownerDb.$executeRaw`ALTER TABLE sessions ADD CONSTRAINT test_refuses CHECK (remember_me) NOT VALID`
    try {
      expect(await submit(person)).toEqual(BUSY)
    } finally {
      await ownerDb.$executeRaw`ALTER TABLE sessions DROP CONSTRAINT test_refuses`
    }
    expect(await sessionOf(user.id)).toBeNull()
    expect(setCookieHeader()).toBeNull()
    expect(await attemptsOf(person)).toMatchObject([{ successful: null }])
  })
})

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in audit entries, answers, addresses or the output', async () => {
  expect(output.length).toBeGreaterThan(50)
  await expectNoSecrets(output, { idNumbers })
})
