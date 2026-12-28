import { clearCookies, redirectOf } from './setup/next-mocks'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { deactivateAccount, reactivateAccount } from '@/app/actions/account-management'
import { loginUser } from '@/app/actions/auth'
import AccountsPage from '@/app/admin/accounts/page'
import EditAccountPage from '@/app/admin/accounts/[id]/edit/page'
import * as accounts from '@/lib/accounts'
import { recordAuditLog } from '@/lib/audit'
import { createSession, loginWithNumbers, requireAuth, setSessionCookie } from '@/lib/auth'
import { db } from '@/lib/db'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import { itIsOnlyForAdmins, logIn, logInAs } from './setup/log-in'
import { captureOutput, expectNoSecrets } from './setup/no-secrets'
import { comeFrom, createUser, formData, idNumbers, newPerson, type Person } from './setup/people'

vi.mock('@/lib/audit', { spy: true })

const SAVED = { success: true, data: null }
const STALE = { success: false, error: 'account.staleData' }
const SELF = { success: false, error: 'account.cannotDeactivateSelf' }
const LAST_ADMIN = { success: false, error: 'account.cannotDeactivateLastAdmin' }
const SESSION_EXPIRED = { success: false, error: 'auth.sessionExpired' }
const INACTIVE = { success: false, error: 'auth.accountInactive' }
let output: unknown[]

const reload = (id: string) =>
  db.user.findUniqueOrThrow({ where: { id }, include: { session: true } })
const entriesOf = async (adminId: string) =>
  (await db.auditLog.findMany({ where: { userId: adminId }, orderBy: { createdAt: 'asc' } })).map(
    ({ action, details, ipAddress }) => ({ action, details, ipAddress })
  )

async function login({ phoneNumber, idNumber, ipAddress }: Person) {
  clearCookies()
  comeFrom(ipAddress)
  let answer: unknown
  const path = await redirectOf(async () => {
    answer = await loginUser(null, formData({ phoneNumber, idNumber }))
  })
  return path ?? answer
}

async function useBrowserOf(admin: { id: string; ipAddress: string }) {
  clearCookies()
  await logIn(admin.id)
  comeFrom(admin.ipAddress)
}

beforeAll(() => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  output = captureOutput()
})
beforeEach(clearCookies)
afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('deactivating and reactivating', () => {
  it('ends the session at once, blocks the login, and gives the login back', async () => {
    const person = newPerson()
    const user = await createUser(person, { role: 'TEACHER' })
    expect(await login(person)).toBe('/teacher/dashboard')
    const { token } = await db.$transaction((tx) => createSession(tx, user.id, null, true))
    const before = await reload(user.id)
    const entries = await db.auditLog.count({ where: { userId: user.id } })

    const admin = await logInAs('ADMIN')
    expect(await deactivateAccount(user.id)).toEqual(SAVED)
    const after = await reload(user.id)
    expect(after).toEqual({ ...before, deactivatedAt: expect.any(Date), updatedAt: expect.any(Date), session: null })
    expect(await db.auditLog.count({ where: { userId: user.id } })).toBe(entries)
    const entry = { details: { accountId: user.id }, ipAddress: admin.ipAddress }
    expect(await entriesOf(admin.id)).toEqual([{ action: 'account_deactivated', ...entry }])

    clearCookies()
    await setSessionCookie(token, true)
    expect(await redirectOf(requireAuth)).toBe('/login?expired=1')
    expect(await login(person)).toEqual(INACTIVE)

    await useBrowserOf(admin)
    expect(await reactivateAccount(user.id)).toEqual(SAVED)
    expect(await reload(user.id)).toEqual({ ...before, session: null, updatedAt: expect.any(Date) })
    expect((await entriesOf(admin.id))[1]).toEqual({ action: 'account_reactivated', ...entry })
    expect(await login(person)).toBe('/teacher/dashboard')
  })

  it('keeps the first date and writes nothing when it is already done', async () => {
    const { id } = await createUser(newPerson())
    const admin = await logInAs('ADMIN')
    expect(await reactivateAccount(id)).toEqual(SAVED)
    expect(await entriesOf(admin.id)).toEqual([])

    await Promise.all([deactivateAccount(id), deactivateAccount(id)])
    const { deactivatedAt } = await reload(id)
    expect(await deactivateAccount(id)).toEqual(SAVED)
    expect((await reload(id)).deactivatedAt).toEqual(deactivatedAt)
    expect(await entriesOf(admin.id)).toHaveLength(1)
  })

  it('refuses the own account, also when the ID is written in another way', async () => {
    const admin = await logInAs('ADMIN')
    await logInAs('ADMIN')
    await useBrowserOf(admin)
    expect(await deactivateAccount(admin.id)).toEqual(SELF)
    expect(await deactivateAccount(admin.id.toUpperCase())).toEqual(STALE)
    expect((await reload(admin.id)).deactivatedAt).toBeNull()
    expect(await entriesOf(admin.id)).toEqual([])
  })

  it.each(['', 'x', '11111111-1111-4111-8111-111111111111', null, { id: 'x' }, ['x']])(
    'refuses the unknown ID %j',
    async (id) => {
      const admin = await logInAs('ADMIN')
      expect(await deactivateAccount(id as string)).toEqual(STALE)
      expect(await reactivateAccount(id as string)).toEqual(STALE)
      expect(await entriesOf(admin.id)).toEqual([])
    }
  )

  it.each(['TEACHER', 'STUDENT', 'ADMIN'] as const)('saves nothing for a %s when the audit entry fails', async (role) => {
    const { id } = await createUser(newPerson(), { role })
    await db.$transaction((tx) => createSession(tx, id, null, false))
    const before = await reload(id)
    await logInAs('ADMIN')
    vi.mocked(recordAuditLog).mockRejectedValueOnce(new Error('failed'))
    expect(await deactivateAccount(id)).toEqual({ success: false, error: 'auth.busy' })
    expect(await reload(id)).toEqual(before)
  })
})

describe('the last admin', () => {
  // The other tests of this file made many admins
  async function onlyTheseAdmins(count: number) {
    await db.user.updateMany({ where: { role: 'ADMIN' }, data: { deactivatedAt: new Date() } })
    return Promise.all(Array.from({ length: count }, () => createUser(newPerson(), { role: 'ADMIN' })))
  }
  const activeAdmins = () => db.user.count({ where: { role: 'ADMIN', deactivatedAt: null } })
  const by = (id: string) => ({ id, ipAddress: null })

  it('stays active when two admins deactivate each other at the same time', async () => {
    for (let round = 0; round < 10; round++) {
      const [a, b] = await onlyTheseAdmins(2)
      const answers = await Promise.all([
        accounts.deactivateAccount(by(a.id), b.id),
        accounts.deactivateAccount(by(b.id), a.id),
      ])
      expect(answers).toContainEqual(SAVED)
      expect(answers).toContainEqual(LAST_ADMIN)
      expect(await activeAdmins()).toBe(1)
    }
  })

  it('stays active when many admins deactivate each other in a circle', async () => {
    const admins = await onlyTheseAdmins(6)
    await Promise.all(admins.map(({ id }, i) => accounts.deactivateAccount(by(id), admins[(i + 1) % 6].id)))
    expect(await activeAdmins()).toBeGreaterThanOrEqual(1)
  })

  it('can still deactivate others, and an admin who was just deactivated cannot', async () => {
    const [a, b, c] = await onlyTheseAdmins(3)
    const { id } = await createUser(newPerson())
    expect(await accounts.deactivateAccount(by(a.id), b.id)).toEqual(SAVED)
    // Not the last one: a is still active
    expect(await accounts.deactivateAccount(by(b.id), c.id)).toEqual(SESSION_EXPIRED)
    expect(await accounts.deactivateAccount(by(a.id), c.id)).toEqual(SAVED)
    expect(await accounts.deactivateAccount(by(b.id), id)).toEqual(SESSION_EXPIRED)
    expect(await accounts.reactivateAccount(by(b.id), b.id)).toEqual(SESSION_EXPIRED)
    expect(await accounts.deactivateAccount(by(id), id)).toEqual(SELF)
    const { id: teacher } = await createUser(newPerson(), { role: 'TEACHER' })
    expect(await accounts.deactivateAccount(by(teacher), id)).toEqual(SESSION_EXPIRED)
    expect(await accounts.deactivateAccount(by(a.id), id)).toEqual(SAVED)
    expect(await activeAdmins()).toBe(1)
  })
})

describe('next to other changes', () => {
  const deadlocks = async () => {
    const [{ count }] = await db.$queryRaw<{ count: bigint }[]>`
      SELECT deadlocks AS count FROM pg_stat_database WHERE datname = current_database()`
    return count
  }

  // The shape of runChange in the design of academic-structure, §6.1: its lock, the acting user, then foreign keys
  const academicChange = (adminId: string, studentIds: string[]) =>
    db.$transaction(async (tx) => {
      await waitForKeys(tx, ['academic-structure'])
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${adminId}::uuid FOR SHARE`
      for (const userId of [...studentIds, adminId]) {
        await recordAuditLog(tx, userId, 'class_updated', {}, null) // Any row that points to the user
      }
    })

  it('does not deadlock with other admins, logins and changes of the academic structure', async () => {
    const people = Array.from({ length: 4 }, () => newPerson())
    const students = await Promise.all(people.map((person) => createUser(person)))
    const admins = await Promise.all([1, 2, 3].map(() => createUser(newPerson(), { role: 'ADMIN' })))
    const ids = students.map(({ id }) => id)
    const before = await deadlocks()

    for (let round = 0; round < 15; round++) {
      const [a, b, c] = admins.map(({ id }) => ({ id, ipAddress: null }))
      const student = ids[round % 4]
      const { phoneNumber, idNumber } = newPerson()
      const details = { fullName: `طالب ${'ا'.repeat(round + 1)}`, phoneNumber, idNumber }
      await Promise.all([
        accounts.deactivateAccount(a, student),
        accounts.reactivateAccount(b, student),
        accounts.editAccount(c, { id: student, ...details }),
        accounts.editAccount(b, { id: a.id, ...details, idNumber: newPerson().idNumber }),
        academicChange(a.id, ids),
        academicChange(b.id, [...ids].reverse()),
        db.$transaction((tx) => createSession(tx, student, null, false)),
        ...people.map((person) => loginWithNumbers({ ...person, rememberMe: false })),
        loginWithNumbers({ phoneNumber, idNumber, rememberMe: false, ipAddress: null }),
      ])
    }
    // PostgreSQL adds its counters a moment later
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect(await deadlocks()).toBe(before)
  })
})

it('changes nothing when pages are opened', async () => {
  const { id } = await createUser(newPerson(), { deactivated: true })
  await logInAs('ADMIN')
  const snapshot = async () => JSON.stringify([await db.user.findMany({ orderBy: { id: 'asc' } }), await db.auditLog.count()])
  const before = await snapshot()
  const query = { deactivate: id, reactivate: id, id, action: 'reactivate' }
  await AccountsPage({ searchParams: Promise.resolve(query) })
  await EditAccountPage({ params: Promise.resolve({ id }) })
  expect(await snapshot()).toBe(before)
})

describe.each([
  ['deactivateAccount', deactivateAccount, false],
  ['reactivateAccount', reactivateAccount, true],
] as const)('access to %s', (_name, action, deactivated) => {
  let id = ''
  beforeAll(async () => {
    id = (await createUser(newPerson(), { deactivated })).id
  })
  itIsOnlyForAdmins(
    () => action(id),
    async () => expect((await reload(id)).deactivatedAt !== null).toBe(deactivated)
  )
})

// Last, so it searches everything that the tests above wrote
it('leaves no secrets in the output and the audit log', async () => {
  await expectNoSecrets(output, { idNumbers })
})
