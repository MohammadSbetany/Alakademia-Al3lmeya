import { clearCookies, redirectOf } from './setup/next-mocks'
import { refresh } from 'next/cache'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetLogin } from '@/app/actions/account-management'
import { activateAccount, loginUser } from '@/app/actions/auth'
import * as accounts from '@/lib/accounts'
import { recordAuditLog } from '@/lib/audit'
import { beginAttempt, failAttempt, issueActivationCode, requireAuth } from '@/lib/auth'
import { db } from '@/lib/db'
import { findLoginIdentity } from '@/lib/db/queries/users'
import { computeIdNumberHmac } from '@/lib/security'
import { itIsOnlyForAdmins, logIn, logInAs } from './setup/log-in'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'
import { comeFrom, createUser, formData, idNumbers, newPerson, type Person } from './setup/people'

vi.mock('@/lib/audit', { spy: true })
vi.mock('@/lib/db/queries/users', { spy: true })

const OLD_PASSWORD = 'the old password'
const NEW_PASSWORD = 'the new password'
const STALE = { success: false, error: 'account.staleData' }
const INVALID_LOGIN = { success: false, error: 'auth.invalidCredentials' }
const LOCKED = { success: false, error: 'auth.rateLimited' }
const codes: string[] = []
let output: unknown[]

const reload = (id: string) =>
  db.user.findUniqueOrThrow({ where: { id }, include: { session: true, activationCodes: true } })
const attemptsOf = ({ phoneNumber }: Person) => db.loginAttempt.count({ where: { phoneNumber, successful: false } })
const locksOf = async ({ phoneNumber }: Person) =>
  (await db.rateLimitLock.findMany({ where: { identifier: { contains: phoneNumber } } })).map(({ identifier }) => identifier)

/** Submits as this person, from their own browser */
async function submit(run: () => Promise<unknown>, person: Person) {
  clearCookies()
  comeFrom(person.ipAddress)
  let answer: unknown
  const path = await redirectOf(async () => {
    answer = await run()
  })
  return path ?? answer
}
const login = (person: Person, password: string) =>
  submit(() => loginUser(null, formData({ phoneNumber: person.phoneNumber, idNumber: person.idNumber, password })), person)
const activate = (person: Person, code: string) => {
  const { phoneNumber, idNumber } = person
  const passwords = { password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }
  return submit(() => activateAccount(null, formData({ phoneNumber, idNumber, code, ...passwords })), person)
}

async function useBrowserOf(admin: { id: string; ipAddress: string }) {
  clearCookies()
  await logIn(admin.id)
  comeFrom(admin.ipAddress)
}

async function reset(id: string): Promise<string> {
  const answer = await resetLogin(id)
  if (!answer.success) throw new Error(answer.error)
  codes.push(answer.data.code)
  return answer.data.code
}

async function fail(person: Person, times: number) {
  const { phoneNumber, idNumber, ipAddress } = person
  for (let i = 0; i < times; i++) {
    const input = { phoneNumber, idNumberHmac: computeIdNumberHmac(idNumber), ipAddress, attemptType: 'login' as const }
    const begun = await beginAttempt(input)
    if (!begun.success) throw new Error(begun.error)
    await failAttempt(begun.data, null)
  }
}

beforeAll(() => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  output = captureOutput()
})
beforeEach(() => {
  clearCookies()
  vi.mocked(refresh).mockClear()
})
afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('resetting a login', () => {
  it('ends the old password, session and code, and gives a new code that works', async () => {
    const person = newPerson()
    const user = await createUser(person, { password: OLD_PASSWORD })
    expect(await login(person, OLD_PASSWORD)).toBe('/student/dashboard')
    const oldCode = await db.$transaction((tx) => issueActivationCode(tx, user.id))
    codes.push(oldCode)

    const admin = await logInAs('ADMIN')
    const code = await reset(user.id)
    expect(code).toMatch(/^\d{6}$/)
    const after = await reload(user.id)
    expect(after).toMatchObject({ passwordHash: null, session: null, deactivatedAt: null, fullName: user.fullName })
    expect(after.activationCodes.filter(({ cancelledAt }) => cancelledAt === null)).toHaveLength(1)
    const entries = await db.auditLog.findMany({ where: { userId: admin.id } })
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ action: 'password_reset', ipAddress: admin.ipAddress })
    expect(entries[0].details).toEqual({ accountId: user.id })

    expect(await login(person, OLD_PASSWORD)).toEqual(INVALID_LOGIN)
    if (oldCode !== code) {
      expect(await activate(person, oldCode)).toMatchObject({ error: 'activation.codeInvalid' })
    }
    expect(await activate(person, code)).toBe('/student/dashboard')
    expect(await login(person, NEW_PASSWORD)).toBe('/student/dashboard')
  })

  it('clears the failures and the lock of this phone + ID, and nothing else', async () => {
    const person = newPerson()
    const sibling = newPerson({ phoneNumber: person.phoneNumber })
    const { id } = await createUser(person, { password: OLD_PASSWORD })
    await fail(person, 5)
    await fail(sibling, 5)
    expect(await login(person, OLD_PASSWORD)).toEqual(LOCKED)
    expect(await locksOf(person)).toHaveLength(2)

    await logInAs('ADMIN')
    const code = await reset(id)
    expect(await attemptsOf(person)).toBe(5)
    expect(await locksOf(person)).toEqual([
      `phone-id:${person.phoneNumber}:${computeIdNumberHmac(sibling.idNumber)}`,
    ])
    expect(await activate(person, code)).toBe('/student/dashboard')
  })

  it('does not refresh the page, so an admin can read the code of the own reset', async () => {
    const admin = await logInAs('ADMIN')
    await reset(admin.id)
    expect(refresh).not.toHaveBeenCalled()
    expect(await redirectOf(requireAuth)).toBe('/login?expired=1')
  })

  it('refuses a deactivated account, for which the code would not work', async () => {
    const person = newPerson()
    const user = await createUser(person, { password: OLD_PASSWORD, deactivated: true })
    await fail(person, 2)
    await logInAs('ADMIN')
    expect(await resetLogin(user.id)).toEqual({ success: false, error: 'auth.accountInactive' })
    expect((await reload(user.id)).passwordHash).toBe(user.passwordHash)
    expect(await attemptsOf(person)).toBe(2)
  })

  it.each(['', 'x', '11111111-1111-4111-8111-111111111111', null])('refuses the unknown ID %j', async (id) => {
    const admin = await logInAs('ADMIN')
    expect(await resetLogin(id as string)).toEqual(STALE)
    expect(await db.auditLog.count({ where: { userId: admin.id } })).toBe(0)
  })

  it('saves nothing when the phone number changes in the same moment', async () => {
    const person = newPerson()
    const user = await createUser(person, { password: OLD_PASSWORD })
    await logInAs('ADMIN')
    const old = await db.user.findUniqueOrThrow({ where: { id: user.id } })
    await db.user.update({ where: { id: user.id }, data: { phoneNumber: newPerson().phoneNumber } })
    // As if the edit was saved right after the reset had read the account
    vi.mocked(findLoginIdentity).mockImplementationOnce((() => Promise.resolve(old)) as never)
    expect(await resetLogin(user.id)).toEqual(STALE)
    expect(await reload(user.id)).toMatchObject({ passwordHash: user.passwordHash, activationCodes: [] })
  })

  it('saves nothing when the audit entry fails', async () => {
    const person = newPerson()
    const { id } = await createUser(person, { password: OLD_PASSWORD })
    await fail(person, 3)
    const before = await reload(id)
    await logInAs('ADMIN')
    vi.mocked(recordAuditLog).mockRejectedValueOnce(new Error(`failed for ${person.idNumber}`))
    expect(await resetLogin(id)).toEqual({ success: false, error: 'auth.busy' })
    expect(await reload(id)).toEqual(before)
    expect(await attemptsOf(person)).toBe(3)
  })

  it('refuses an admin who was deactivated a moment ago', async () => {
    const { id } = await createUser(newPerson(), { password: OLD_PASSWORD })
    const admin = await createUser(newPerson(), { role: 'ADMIN', deactivated: true })
    const answer = await accounts.resetLogin({ id: admin.id, ipAddress: null }, id)
    expect(answer).toEqual({ success: false, error: 'auth.sessionExpired' })
    expect((await reload(id)).passwordHash).not.toBeNull()
  })
})

describe('at the same time', () => {
  it('leaves one open code, and never a session with the old password', async () => {
    for (let round = 0; round < 5; round++) {
      const person = newPerson()
      const { id } = await createUser(person, { password: OLD_PASSWORD })
      const admin = await logInAs('ADMIN')
      const change = { id: admin.id, ipAddress: null }
      const [first, second] = await Promise.all([
        accounts.resetLogin(change, id),
        accounts.resetLogin(change, id),
        login(person, OLD_PASSWORD),
      ])
      for (const answer of [first, second]) if (answer.success) codes.push(answer.data.code)
      expect([first.success, second.success]).toEqual([true, true])
      const user = await reload(id)
      expect(user).toMatchObject({ passwordHash: null, session: null })
      expect(user.activationCodes.filter(({ cancelledAt }) => cancelledAt === null)).toHaveLength(1)
    }
  })

  it('does not deadlock with failed logins, edits and two admins who reset each other', async () => {
    const people = [newPerson(), newPerson()]
    const [a, b] = await Promise.all(people.map((person) => createUser(person, { role: 'ADMIN' })))
    const by = (id: string) => ({ id, ipAddress: null })
    for (let round = 0; round < 10; round++) {
      const { fullName, phoneNumber } = b
      const answers = await Promise.all([
        accounts.resetLogin(by(a.id), b.id),
        accounts.resetLogin(by(b.id), a.id),
        accounts.editAccount(by(a.id), { id: b.id, fullName: `${fullName} ${'ا'.repeat(round + 1)}`, phoneNumber, idNumber: '' }),
        fail(people[0], 1),
        fail(people[1], 1),
      ])
      expect(answers.slice(0, 3).every((answer) => answer && answer.success)).toBe(true)
      for (const answer of answers.slice(0, 2)) codes.push((answer as { data: { code: string } }).data.code)
      await db.loginAttempt.deleteMany({ where: { phoneNumber: { in: people.map((person) => person.phoneNumber) } } })
    }
  })
})

describe('access', () => {
  let id = ''
  beforeAll(async () => {
    id = (await createUser(newPerson(), { password: OLD_PASSWORD })).id
  })
  itIsOnlyForAdmins(
    () => resetLogin(id),
    async () => expect(await reload(id)).toMatchObject({ passwordHash: expect.any(String), activationCodes: [] })
  )
})

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in the output and the audit log', async () => {
  expect(codes.length).toBeGreaterThan(5)
  await expectNoSecrets(output, { idNumbers, codes, passwords: [OLD_PASSWORD, NEW_PASSWORD] })
})
