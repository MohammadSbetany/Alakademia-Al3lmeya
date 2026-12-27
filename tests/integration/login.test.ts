import { clearCookies, redirectOf, setCookieHeader } from './setup/next-mocks'
import * as argon2 from '@node-rs/argon2'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import type { Role } from '@/generated/prisma/client'
import { recordAuditLog } from '@/lib/audit'
import {
  beginAttempt,
  clearPhoneIdFailures,
  dashboardPath,
  deleteUserSessions,
  issueActivationCode,
  readSessionCookie,
  validateSession,
  type AuthError,
} from '@/lib/auth'
import { db } from '@/lib/db'
import { computeIdNumberHmac } from '@/lib/security'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'
import { arabicDigits, comeFrom, createUser, formData, idNumbers, newPerson, type Person } from './setup/people'

// The real functions, with their calls recorded
vi.mock('@node-rs/argon2', { spy: true })

const DAY = 24 * 60 * 60 * 1000
const PASSWORD = 'my old password 2026'
const WRONG = 'some other password'

const INVALID = { success: false, error: 'auth.invalidCredentials' }
const INACTIVE = { success: false, error: 'auth.accountInactive' }
const LOCKED = { success: false, error: 'auth.rateLimited' }
const BUSY = { success: false, error: 'auth.busy' }

const passwords = [PASSWORD, WRONG]
const codes: string[] = []
let output: unknown[]

async function member(options: Parameters<typeof createUser>[1] = {}) {
  const person = newPerson()
  return { person, user: await createUser(person, { password: PASSWORD, ...options }) }
}

/** Submits the form, and returns the error or where it redirects to */
async function submit(person: Person, password = PASSWORD, changes: Record<string, string> = {}) {
  comeFrom(person.ipAddress)
  const { phoneNumber, idNumber } = person
  let answer: AuthError | string | null = null
  const path = await redirectOf(async () => {
    answer = await loginUser(null, formData({ phoneNumber, idNumber, password, ...changes }))
  })
  output.push(answer, path) // Answers must not contain secrets either
  return path ?? answer
}

const attemptsOf = (person: Person) =>
  db.loginAttempt.findMany({ where: { phoneNumber: person.phoneNumber }, orderBy: { attemptedAt: 'asc' } })
const entriesOf = (person: Person) =>
  db.auditLog.findMany({ where: { ipAddress: person.ipAddress }, orderBy: { createdAt: 'asc' } })
const sessionOf = (userId: string) => db.session.findUnique({ where: { userId } })
const currentUser = async () => validateSession((await readSessionCookie()) ?? '')

/** What the login reset by an admin does */
function resetLogin(person: Person, userId: string) {
  return db.$transaction(async (tx) => {
    await clearPhoneIdFailures(tx, person.phoneNumber, computeIdNumberHmac(person.idNumber))
    await tx.user.update({ where: { id: userId }, data: { passwordHash: null } })
    codes.push(await issueActivationCode(tx, userId))
    await deleteUserSessions(tx, userId)
    await recordAuditLog(tx, userId, 'password_reset', {}, null)
  })
}

function deactivate(userId: string) {
  return db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { deactivatedAt: new Date() } })
    await deleteUserSessions(tx, userId)
    await recordAuditLog(tx, userId, 'account_deactivated', {}, null)
  })
}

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
  it.each(['ADMIN', 'TEACHER', 'STUDENT'] as Role[])('sends the %s to their dashboard', async (role) => {
    const { person, user } = await member({ role })
    expect(await submit(person)).toBe(dashboardPath(role))
    expect(await currentUser()).toEqual({ id: user.id, fullName: user.fullName, role })
    expect(await attemptsOf(person)).toMatchObject([{ successful: true, attemptType: 'login' }])
    expect(await entriesOf(person)).toEqual([])
  })

  it.each([
    ['24 hours', {}, false, DAY],
    ['30 days with remember me', { rememberMe: 'on' }, true, 30 * DAY],
  ])('lasts %s', async (_case, changes, rememberMe, length) => {
    const { person, user } = await member()
    const now = Date.now()
    vi.useFakeTimers({ toFake: ['Date'], now })
    expect(await submit(person, PASSWORD, changes as Record<string, string>)).toBe('/student/dashboard')
    expect(await sessionOf(user.id)).toMatchObject({
      expiresAt: new Date(now + length),
      rememberMe,
      ipAddress: person.ipAddress,
    })
    expect(setCookieHeader()).toContain(`Max-Age=${length / 1000}`)
  })

  it('accepts other phone formats and digits of every keyboard', async () => {
    const { person } = await member({ password: 'كلمة 12345' })
    passwords.push('كلمة 12345', 'كلمة ١٢٣٤٥')
    const international = `00970${person.phoneNumber.slice(1)}`
    expect(await submit(person, 'كلمة 12345', { phoneNumber: international })).toBe('/student/dashboard')
    const typed = { phoneNumber: arabicDigits(person.phoneNumber), idNumber: arabicDigits(person.idNumber) }
    expect(await submit(person, 'كلمة ١٢٣٤٥', typed)).toBe('/student/dashboard')
  })

  it('finds the right person when two share a phone', async () => {
    const first = await member()
    const person = newPerson({ phoneNumber: first.person.phoneNumber })
    const second = await createUser(person, { role: 'TEACHER', password: WRONG })
    expect(await submit(person, WRONG)).toBe('/teacher/dashboard')
    expect((await currentUser())?.id).toBe(second.id)
    expect(await submit(person, PASSWORD)).toEqual(INVALID)
  })

  it('clears the failures', async () => {
    const { person } = await member()
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 4; i++) expect(await submit(person, WRONG)).toEqual(INVALID)
      expect(await submit(person)).toBe('/student/dashboard')
    }
    expect((await attemptsOf(person)).map(({ successful }) => successful)).toEqual([true, true])
  })

  it('ends the first session of the same user', async () => {
    const { person, user } = await member()
    await submit(person, PASSWORD, { rememberMe: 'on' })
    const first = (await readSessionCookie())!
    clearCookies()
    await submit(person)
    expect(await validateSession(first)).toBeNull()
    expect((await currentUser())?.id).toBe(user.id)
    expect(await sessionOf(user.id)).toMatchObject({ rememberMe: false })
  })
})

describe('a refused login', () => {
  it('gives the same answer, after the same work, for every wrong login', async () => {
    const unknown = newPerson()
    const [wrong, noPassword, long, otherPhone] = [await member(), await member(), await member(), await member()]
    await db.user.update({ where: { id: noPassword.user.id }, data: { passwordHash: null } })
    const deactivated = await member({ deactivated: true })

    const cases: [Person, string][] = [
      [unknown, PASSWORD],
      [wrong.person, WRONG],
      [wrong.person, ''],
      [noPassword.person, PASSWORD],
      [long.person, 'x'.repeat(129)],
      [{ ...otherPhone.person, phoneNumber: newPerson().phoneNumber }, PASSWORD],
      [deactivated.person, WRONG],
    ]
    for (const [person, password] of cases) {
      vi.mocked(argon2.verify).mockClear()
      expect(await submit(person, password)).toEqual(INVALID)
      expect(argon2.verify).toHaveBeenCalledOnce()
      expect((await attemptsOf(person)).at(-1)).toMatchObject({
        successful: false,
        attemptType: 'login',
        idNumberHmac: computeIdNumberHmac(person.idNumber),
      })
      expect((await entriesOf(person)).at(-1)).toMatchObject({
        action: 'login_failed',
        details: { attemptType: 'login' },
      })
      expect(setCookieHeader()).toBeNull()
    }
    expect((await entriesOf(unknown))[0].userId).toBeNull()
    expect((await entriesOf(wrong.person))[0].userId).toBe(wrong.user.id)
  })

  it('refuses a password of 129 characters also when it is the right one', async () => {
    const { person } = await member({ password: 'x'.repeat(129) })
    expect(await submit(person, 'x'.repeat(129))).toEqual(INVALID)
  })

  it('says that the account is inactive only after the right password', async () => {
    const { person, user } = await member({ deactivated: true })
    expect(await submit(person, WRONG)).toEqual(INVALID)
    expect(await submit(person)).toEqual(INACTIVE)
    expect(await attemptsOf(person)).toMatchObject([{ successful: false }, { successful: false }])
    expect(await entriesOf(person)).toMatchObject([{ userId: user.id }, { userId: user.id }])
    expect(await sessionOf(user.id)).toBeNull()
  })

  it.each([
    [{ phoneNumber: '0612345678' }, { success: false, error: 'account.phoneInvalid', field: 'phoneNumber' }],
    [{ idNumber: '1234567890' }, { success: false, error: 'account.idNumberInvalid', field: 'idNumber' }],
  ])('does not count a wrong format (%#)', async (changes, error) => {
    const { person } = await member()
    expect(await submit(person, PASSWORD, changes as Record<string, string>)).toEqual(error)
    expect(await db.loginAttempt.count({ where: { ipAddress: person.ipAddress } })).toBe(0)
    expect(await entriesOf(person)).toEqual([])
  })

  it('is blocked after 5 failures, also with the right password and without an account', async () => {
    const { person, user } = await member()
    for (const target of [person, newPerson()]) {
      for (let i = 0; i < 5; i++) expect(await submit(target, WRONG)).toEqual(INVALID)
      vi.mocked(argon2.verify).mockClear()
      expect(await submit(target)).toEqual(LOCKED)
      expect(argon2.verify).not.toHaveBeenCalled()
      expect(await attemptsOf(target)).toHaveLength(5)
    }
    expect(await sessionOf(user.id)).toBeNull()

    const now = Date.now()
    vi.useFakeTimers({ toFake: ['Date'], now: now + 15 * 60_000 })
    expect(await submit(person)).toBe('/student/dashboard')
  })
})

describe('other requests at the same moment', () => {
  it('check at most 5 of 20 wrong passwords', async () => {
    const { person, user } = await member()
    const { passwordHash } = await db.user.findUniqueOrThrow({ where: { id: user.id } })
    vi.mocked(argon2.verify).mockClear()
    const answers = await Promise.all(Array.from({ length: 20 }, () => submit(person, WRONG)))
    expect(answers.map((answer) => JSON.stringify(answer)).sort()).toEqual([
      ...Array(5).fill(JSON.stringify(INVALID)),
      ...Array(15).fill(JSON.stringify(LOCKED)),
    ])
    const hashes = vi.mocked(argon2.verify).mock.calls.map(([hash]) => hash)
    expect(hashes).toEqual(Array(5).fill(passwordHash))
  })

  it('give the busy message, the same with and without an account', async () => {
    const people = [(await member()).person, newPerson()]
    for (const { phoneNumber, idNumber, ipAddress } of people) {
      const idNumberHmac = computeIdNumberHmac(idNumber)
      for (let i = 0; i < 5; i++) {
        await beginAttempt({ phoneNumber, idNumberHmac, ipAddress, attemptType: 'login' })
      }
    }
    vi.mocked(argon2.verify).mockClear()
    expect(await Promise.all(people.map((person) => submit(person)))).toEqual([BUSY, BUSY])
    expect(argon2.verify).not.toHaveBeenCalled()
  }, 10_000)

  // Runs after the right password was checked, and before the session is saved
  const afterTheCheck = (change: () => Promise<unknown>) =>
    vi.mocked(argon2.verify).mockImplementationOnce(async () => {
      await change()
      return true
    })

  it('do not start a session after a login reset', async () => {
    const { person, user } = await member()
    afterTheCheck(() => resetLogin(person, user.id))
    expect(await submit(person)).toEqual(INVALID)
    expect(await sessionOf(user.id)).toBeNull()
    expect(setCookieHeader()).toBeNull()
    expect(await attemptsOf(person)).toMatchObject([{ successful: false }])
  })

  it('do not start a session after a deactivation', async () => {
    const { person, user } = await member()
    afterTheCheck(() => deactivate(user.id))
    expect(await submit(person)).toEqual(INVALID)
    expect(await sessionOf(user.id)).toBeNull()
    expect(setCookieHeader()).toBeNull()
  })

  // Both need the key of the phone + ID and the row of the user. Taken in another order, they deadlock.
  it('wait for a login reset that has just begun', async () => {
    const { person, user } = await member()
    let reset!: Promise<unknown>
    afterTheCheck(async () => {
      const begun = Promise.withResolvers<void>()
      reset = db.$transaction(async (tx) => {
        await clearPhoneIdFailures(tx, person.phoneNumber, computeIdNumberHmac(person.idNumber))
        begun.resolve()
        await sleep(300)
        await tx.user.update({ where: { id: user.id }, data: { passwordHash: null } })
      })
      await begun.promise
    })
    expect(await submit(person)).toEqual(INVALID)
    await reset
    expect(await sessionOf(user.id)).toBeNull()
  })

  it('wait for a deactivation that is not saved yet', async () => {
    const { person, user } = await member()
    let login!: ReturnType<typeof submit>
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { deactivatedAt: new Date() } })
      await deleteUserSessions(tx, user.id)
      login = submit(person)
      await sleep(300)
    })
    expect(await login).toEqual(INVALID)
    expect(await sessionOf(user.id)).toBeNull()
  })

  it.each([
    ['a login reset', (person: Person, id: string) => resetLogin(person, id)],
    ['a deactivation', (_person: Person, id: string) => deactivate(id)],
  ])('leave no session next to %s, and never deadlock', async (_case, change) => {
    const members = await Promise.all(Array.from({ length: 15 }, () => member()))
    await Promise.all(
      members.flatMap(({ person, user }, i) => [
        submit(person),
        submit(person, WRONG),
        // At different moments of the login
        sleep(i * 4).then(() => change(person, user.id)),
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
  it('checks no password, and says that the site is busy', async () => {
    const { person, user } = await member()
    const count = vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error(`no answer for ${person.idNumber}`))
    vi.mocked(argon2.verify).mockClear()
    expect(await submit(person)).toEqual(BUSY)
    count.mockRestore()
    expect(argon2.verify).not.toHaveBeenCalled()
    expect(await sessionOf(user.id)).toBeNull()
  })
})

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in audit entries, answers or the output', async () => {
  expect(output.length).toBeGreaterThan(50)
  await expectNoSecrets(output, { idNumbers, passwords, codes })
})
