import { clearCookies, redirectOf, setCookieHeader } from './setup/next-mocks'
import * as argon2 from '@node-rs/argon2'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { activateAccount } from '@/app/actions/auth'
import type { Role } from '@/generated/prisma/client'
import { recordAuditLog } from '@/lib/audit'
import {
  beginAttempt,
  clearPhoneIdFailures,
  dashboardPath,
  failAttempt,
  issueActivationCode,
  readSessionCookie,
  validateSession,
  verifyPassword,
  type AuthError,
} from '@/lib/auth'
import { db } from '@/lib/db'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'
import { arabicDigits, comeFrom, createUser, formData, idNumbers, newPerson, type Person } from './setup/people'

// The real functions, with their calls recorded
vi.mock('@node-rs/argon2', { spy: true })
vi.mock('@/lib/audit', { spy: true })

const DAY = 24 * 60 * 60 * 1000
const PASSWORD = 'my new password 2026'

const CODE_INVALID = { success: false, error: 'activation.codeInvalid', field: 'code' }
const CODE_EXPIRED = { success: false, error: 'activation.codeExpired', field: 'code' }
const INACTIVE = { success: false, error: 'activation.accountInactive' }
const LOCKED = { success: false, error: 'auth.rateLimited' }
const BUSY = { success: false, error: 'auth.busy' }

const codes: string[] = []
const passwords = [PASSWORD]
let output: unknown[]

async function issue(userId: string) {
  const code = await db.$transaction((tx) => issueActivationCode(tx, userId))
  codes.push(code)
  return code
}

async function invite(options: Parameters<typeof createUser>[1] = {}) {
  const person = newPerson()
  const user = await createUser(person, options)
  return { person, user, code: await issue(user.id) }
}

const wrong = (code: string) => (code === '000000' ? '000001' : '000000')

/** Submits the form, and returns the error or where it redirects to */
async function submit(person: Person, code: string, changes: Record<string, string> = {}) {
  comeFrom(person.ipAddress)
  const fields = {
    phoneNumber: person.phoneNumber,
    idNumber: person.idNumber,
    code,
    password: PASSWORD,
    passwordConfirmation: PASSWORD,
    ...changes,
  }
  let answer: AuthError | string | null = null
  const path = await redirectOf(async () => {
    answer = await activateAccount(null, formData(fields))
  })
  output.push(answer, path) // Answers must not contain secrets either
  return path ?? answer
}

const attemptsOf = (person: Person) =>
  db.loginAttempt.findMany({ where: { phoneNumber: person.phoneNumber }, orderBy: { attemptedAt: 'asc' } })
const entriesOf = (person: Person) =>
  db.auditLog.findMany({ where: { ipAddress: person.ipAddress }, orderBy: { createdAt: 'asc' } })
const reload = (id: string) =>
  db.user.findUniqueOrThrow({ where: { id }, include: { session: true, activationCodes: true } })

async function expectNothingSaved(userId: string) {
  const user = await reload(userId)
  expect(user).toMatchObject({ passwordHash: null, session: null })
  expect(user.activationCodes.every(({ usedAt }) => usedAt === null)).toBe(true)
  expect(await db.auditLog.count({ where: { userId, action: 'password_set' } })).toBe(0)
  expect(setCookieHeader()).toBeNull()
}

beforeAll(() => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  output = captureOutput()
})

beforeEach(clearCookies)

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(recordAuditLog).mockClear()
})

afterAll(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('a successful activation', () => {
  it.each(['ADMIN', 'TEACHER', 'STUDENT'] as Role[])('sends the %s to their dashboard', async (role) => {
    const { person, user, code } = await invite({ role })
    expect(await submit(person, code)).toBe(dashboardPath(role))
    expect(await validateSession((await readSessionCookie())!)).toEqual({ id: user.id, fullName: user.fullName, role })
  })

  it('sets the password, uses the code, starts a 24-hour session and clears the failures', async () => {
    const { person, user, code } = await invite()
    for (let i = 0; i < 4; i++) expect(await submit(person, wrong(code))).toEqual(CODE_INVALID)
    const now = Date.now()
    vi.useFakeTimers({ toFake: ['Date'], now })
    expect(await submit(person, code)).toBe('/student/dashboard')

    const saved = await reload(user.id)
    expect(await verifyPassword(saved.passwordHash!, PASSWORD)).toBe(true)
    expect(saved.activationCodes).toMatchObject([{ usedAt: new Date(now), cancelledAt: null }])
    expect(saved.session).toMatchObject({
      expiresAt: new Date(now + DAY),
      rememberMe: false,
      ipAddress: person.ipAddress,
    })
    expect(setCookieHeader()).toContain('Max-Age=86400')
    expect(await attemptsOf(person)).toMatchObject([{ successful: true, attemptType: 'activation' }])
    const entries = await entriesOf(person)
    expect(entries.map(({ action }) => action)).toEqual([...Array(4).fill('login_failed'), 'password_set'])
    expect(entries.at(-1)).toMatchObject({ userId: user.id, details: {}, ipAddress: person.ipAddress })
  })

  it('accepts digits of every keyboard, other phone formats, and spaces around the numbers', async () => {
    const { person, user, code } = await invite()
    const changes = {
      phoneNumber: arabicDigits(`+970 ${person.phoneNumber.slice(1, 3)}-${person.phoneNumber.slice(3)}`),
      idNumber: ` ${arabicDigits(person.idNumber)} `,
      password: 'كلمة 12345',
      passwordConfirmation: 'كلمة ١٢٣٤٥',
    }
    passwords.push(changes.password, changes.passwordConfirmation)
    expect(await submit(person, ` ${arabicDigits(code)}\n`, changes)).toBe('/student/dashboard')
    const { passwordHash } = await reload(user.id)
    expect(await verifyPassword(passwordHash!, changes.password)).toBe(true)
    expect(await verifyPassword(passwordHash!, changes.passwordConfirmation)).toBe(true)
  })

  it('finds the right person when two share a phone', async () => {
    const first = await invite()
    const second = newPerson({ phoneNumber: first.person.phoneNumber })
    const { id } = await createUser(second)
    expect(await submit(second, await issue(id))).toBe('/student/dashboard')
    expect((await reload(id)).passwordHash).not.toBeNull()
    expect((await reload(first.user.id)).passwordHash).toBeNull()
  })
})

describe('typing mistakes', () => {
  const short = { success: false, error: 'activation.passwordTooShort', field: 'password' }
  const long = { success: false, error: 'activation.passwordTooLong', field: 'password' }
  const mismatch = { success: false, error: 'activation.passwordMismatch', field: 'passwordConfirmation' }
  const phone = { success: false, error: 'account.phoneInvalid', field: 'phoneNumber' }
  const id = { success: false, error: 'account.idNumberInvalid', field: 'idNumber' }
  const both = (password: string) => ({ password, passwordConfirmation: password })

  it.each([
    ['7 characters', both('x'.repeat(7)), short],
    ['no password', both(''), short],
    ['129 characters', both('x'.repeat(129)), long],
    ['different passwords', { passwordConfirmation: `${PASSWORD} ` }, mismatch],
    ['no confirmation', { passwordConfirmation: '' }, mismatch],
    ['a wrong phone', { phoneNumber: '0212345678' }, phone],
    ['8 digits in the ID number', { idNumber: '12345678' }, id],
    ['letters in the ID number', { idNumber: '12345678x' }, id],
  ] as [string, Record<string, string>, AuthError][])(
    'use no attempt: %s',
    async (_case, changes, error) => {
      const { person, user, code } = await invite()
      expect(await submit(person, code, changes)).toEqual(error)
      expect(await db.loginAttempt.count({ where: { ipAddress: person.ipAddress } })).toBe(0)
      expect(await entriesOf(person)).toEqual([])
      expect((await reload(user.id)).activationCodes).toMatchObject([{ attempts: 0 }])
      await expectNothingSaved(user.id)
    }
  )

  it.each([8, 128])('are not in a password of %i characters', async (length) => {
    const { person, code } = await invite()
    expect(await submit(person, code, both('x'.repeat(length)))).toBe('/student/dashboard')
  })

  it('include fields that are missing or that are files', async () => {
    comeFrom(newPerson().ipAddress)
    expect(await activateAccount(null, new FormData())).toEqual(short)
    const form = formData({ password: PASSWORD, passwordConfirmation: PASSWORD, idNumber: '123456789' })
    form.set('phoneNumber', new File(['0599123456'], 'phone.txt'))
    expect(await activateAccount(null, form)).toEqual(phone)
  })
})

describe('a refused activation', () => {
  it('gives the same answer for an unknown person and for a wrong, cancelled, used or missing code', async () => {
    const unknown = newPerson()
    const wrongCode = await invite()
    const cancelled = await invite()
    const newer = await issue(cancelled.user.id)
    const used = await invite()
    await submit(used.person, used.code)
    const none = newPerson()
    await createUser(none)
    const otherPhone = await invite()
    clearCookies()

    const cases: [Person, string][] = [
      [unknown, '123456'],
      [wrongCode.person, wrong(wrongCode.code)],
      [cancelled.person, cancelled.code === newer ? wrong(newer) : cancelled.code],
      [used.person, used.code],
      [none, '123456'],
      [{ ...otherPhone.person, phoneNumber: newPerson().phoneNumber }, otherPhone.code],
    ]
    for (const [person, code] of cases) {
      vi.mocked(argon2.verify).mockClear()
      expect(await submit(person, code)).toEqual(CODE_INVALID)
      expect(argon2.verify).toHaveBeenCalledOnce()
      expect((await attemptsOf(person)).at(-1)).toMatchObject({ successful: false, attemptType: 'activation' })
      expect((await entriesOf(person)).at(-1)).toMatchObject({
        action: 'login_failed',
        details: { attemptType: 'activation' },
      })
      expect(setCookieHeader()).toBeNull()
    }
    // The audit log knows the account, but not when there is none
    expect((await entriesOf(unknown))[0].userId).toBeNull()
    expect((await entriesOf(wrongCode.person))[0].userId).toBe(wrongCode.user.id)
  })

  it('says that the code has expired only when it is right', async () => {
    const { person, user, code } = await invite()
    await db.activationCode.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date() } })
    expect(await submit(person, wrong(code))).toEqual(CODE_INVALID)
    expect(await submit(person, code)).toEqual(CODE_EXPIRED)
    expect(await attemptsOf(person)).toMatchObject([{ successful: false }, { successful: false }])
    await expectNothingSaved(user.id)
  })

  it('says that the account is inactive only when the code is right', async () => {
    const { person, user, code } = await invite({ deactivated: true })
    expect(await submit(person, wrong(code))).toEqual(CODE_INVALID)
    expect(await submit(person, code)).toEqual(INACTIVE)
    expect(await attemptsOf(person)).toMatchObject([{ successful: false }, { successful: false }])
    await expectNothingSaved(user.id)
  })

  it('is blocked after 5 failures, also when they were made on the login page', async () => {
    const { person, user, code } = await invite()
    for (let i = 0; i < 3; i++) {
      const { phoneNumber, ipAddress } = person
      const begun = await beginAttempt({ phoneNumber, idNumberHmac: user.idNumberHmac, ipAddress, attemptType: 'login' })
      if (begun.success) await failAttempt(begun.data, user.id)
    }
    for (let i = 0; i < 2; i++) expect(await submit(person, wrong(code))).toEqual(CODE_INVALID)
    vi.mocked(argon2.verify).mockClear()
    expect(await submit(person, code)).toEqual(LOCKED)
    expect(argon2.verify).not.toHaveBeenCalled()
    await expectNothingSaved(user.id)

    // The same for someone without an account
    const unknown = newPerson()
    for (let i = 0; i < 5; i++) expect(await submit(unknown, '123456')).toEqual(CODE_INVALID)
    expect(await submit(unknown, '123456')).toEqual(LOCKED)
  })
})

describe('other requests at the same moment', () => {
  it('let one code be used only once', async () => {
    const { person, user, code } = await invite()
    const answers = await Promise.all([submit(person, code), submit(person, code), submit(person, code)])
    expect(answers.filter((answer) => answer === '/student/dashboard')).toHaveLength(1)
    expect(answers.filter((answer) => typeof answer !== 'string')).toEqual([CODE_INVALID, CODE_INVALID])
    expect(await db.auditLog.count({ where: { userId: user.id, action: 'password_set' } })).toBe(1)
    expect(await db.session.count({ where: { userId: user.id } })).toBe(1)
  })

  // Runs after the code was checked, and before the password is saved
  const afterTheCheck = (change: () => Promise<unknown>) =>
    vi.mocked(argon2.hash).mockImplementationOnce(async () => {
      await change()
      return argon2.hash('another password')
    })

  it('refuse a code that a login reset cancels in the meantime', async () => {
    const { person, user, code } = await invite()
    afterTheCheck(() =>
      db.$transaction(async (tx) => {
        await clearPhoneIdFailures(tx, person.phoneNumber, user.idNumberHmac)
        codes.push(await issueActivationCode(tx, user.id))
      })
    )
    expect(await submit(person, code)).toEqual(CODE_INVALID)
    await expectNothingSaved(user.id)
    expect(await attemptsOf(person)).toMatchObject([{ successful: false }])
  })

  it('refuse a user who is deactivated in the meantime', async () => {
    const { person, user, code } = await invite()
    afterTheCheck(() => db.user.update({ where: { id: user.id }, data: { deactivatedAt: new Date() } }))
    expect(await submit(person, code)).toEqual(CODE_INVALID)
    await expectNothingSaved(user.id)
  })
})

describe('when something fails', () => {
  it('saves nothing after an error inside the transaction, and the code still works', async () => {
    const { person, user, code } = await invite()
    vi.mocked(recordAuditLog).mockRejectedValueOnce(new Error(`failed for ${person.idNumber} ${PASSWORD} ${code}`))
    const lines = output.length
    expect(await submit(person, code)).toEqual(BUSY)
    await expectNothingSaved(user.id)
    // Logged for the developers, but without the message
    expect(output.slice(lines).join('\n')).toMatch(/^Activation failed: Error.*\n\s+at /)

    expect(await submit(person, code)).toBe('/student/dashboard')
  })

  it('does not check the code when the attempt cannot be counted', async () => {
    const { person, user, code } = await invite()
    const count = vi.spyOn(db, '$transaction').mockRejectedValueOnce(new Error('no connection'))
    vi.mocked(argon2.verify).mockClear()
    expect(await submit(person, code)).toEqual(BUSY)
    count.mockRestore()
    expect(argon2.verify).not.toHaveBeenCalled()
    await expectNothingSaved(user.id)
  })
})

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in audit entries, answers or the output', async () => {
  expect(output.length).toBeGreaterThan(50)
  await expectNoSecrets(output, { idNumbers, passwords, codes })
})
