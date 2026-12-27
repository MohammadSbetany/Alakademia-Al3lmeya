import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccount } from '@/lib/accounts'
import { createSession, validateSession } from '@/lib/auth'
import { loginWithNumbers } from '@/lib/auth/login-user'
import { db } from '@/lib/db'
import { changeIdNumberHmacs, readDatabaseName } from '@/lib/db/queries/operations'
import { secretCheckValue } from '@/lib/operations/secret-check'
import { computeIdNumberHmac, hmacWithSecrets, wrapHmac } from '@/lib/security'
import { findSecrets } from '../setup/no-secrets'
import { ownerDb } from '../setup/owner-db'
import { createUser, idNumbers, newPerson, type Person } from '../setup/people'
import { runScript } from '../setup/run-script'

const newSecret = () => randomBytes(32).toString('hex')
const useExtra = (...secrets: string[]) => vi.stubEnv('HMAC_SECRET_EXTRA', secrets.join(','))
/** The secrets that this database uses now. They change from test to test, like on a real site */
let current: string[] = []
let person: Person

beforeEach(async () => {
  useExtra(...current)
  await db.siteState.upsert({
    where: { name: 'secret_check' },
    create: { name: 'secret_check', value: secretCheckValue(), updatedAt: new Date() },
    update: {},
  })
  person = newPerson()
  await createUser(person)
})
afterEach(() => vi.unstubAllEnvs())

const logIn = async ({ phoneNumber, idNumber, ipAddress }: Person) => {
  const result = await loginWithNumbers({ phoneNumber, idNumber, ipAddress, rememberMe: false })
  return result.success || result.error
}

/** The command as its own process, while this one has no connection, like a site that is stopped */
async function addSecret(extra: string[], { answer, keepOpen = false, env = {}, args = [] as string[] }: {
  answer?: string; keepOpen?: boolean; env?: Record<string, string>; args?: string[]
} = {}) {
  const name = await readDatabaseName(db)
  await ownerDb.$disconnect()
  if (!keepOpen) await db.$disconnect()
  const result = await runScript('add-secret', { env: { HMAC_SECRET_EXTRA: extra.join(','), ...env }, input: `${answer ?? name}\n`, args })
  const output = result.stdout + result.stderr
  expect(findSecrets(output, { idNumbers })).toEqual([])
  for (const secret of [...extra, ...Object.values(env)]) if (secret) expect(output).not.toContain(secret)
  expect(output).not.toMatch(/postgres(ql)?:|05\d{8}/)
  return { ...result, output }
}

const state = async () => ({
  users: await db.user.findMany({ orderBy: { id: 'asc' } }),
  attempts: await db.loginAttempt.findMany({ orderBy: { id: 'asc' } }),
  sessions: await db.session.findMany({ orderBy: { id: 'asc' } }),
  locks: await db.rateLimitLock.findMany({ orderBy: { id: 'asc' } }),
  check: await db.siteState.findMany(),
  entries: await db.auditLog.count(),
})

async function expectRefused(reason: string, ...given: Parameters<typeof addSecret>) {
  const before = await state()
  const { status, output } = await addSecret(...given)
  expect(output).toContain(reason)
  expect(status).toBe(1)
  expect(await state()).toEqual(before)
}

describe('npm run add-secret', () => {
  it('changes every value once and then a second time, and login works with exactly these secrets', async () => {
    const [first, second] = [newSecret(), newSecret()]
    // More than two parts
    await db.$executeRaw`
      INSERT INTO login_attempts (id, phone_number, id_number_hmac, successful)
      SELECT gen_random_uuid(), '0590000000', md5(i::text), false FROM generate_series(1, 12000) i`
    const deactivated = newPerson()
    await createUser(deactivated, { deactivated: true })

    for (const extra of [[first], [first, second]]) {
      expect(await logIn({ ...person, idNumber: '999999998' })).toBe('auth.invalidCredentials')
      expect(await logIn(person)).toBe(true)
      const { id } = await db.user.findFirstOrThrow({ where: { phoneNumber: person.phoneNumber } })
      const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
      await db.rateLimitLock.create({ data: { identifier: `id:${computeIdNumberHmac(person.idNumber)}`, lockedUntil: new Date(Date.now() + 60_000) } })
      const before = await state()

      const { status, output } = await addSecret(extra)
      expect([output.includes(`${before.users.length} accounts use the new secret now`), status]).toEqual([true, 0])

      const after = await state()
      const wrapped = <T extends { idNumberHmac: string }>(rows: T[]) =>
        rows.map((row) => ({ ...row, idNumberHmac: wrapHmac(row.idNumberHmac, extra.at(-1)!) }))
      expect(after.users).toEqual(wrapped(before.users))
      expect(after.attempts).toEqual(wrapped(before.attempts))
      expect([after.sessions, after.locks, after.entries]).toEqual([[], [], before.entries + 1])
      expect(await validateSession(token)).toBeNull()

      const entry = await db.auditLog.findFirstOrThrow({ orderBy: { createdAt: 'desc' } })
      expect(entry).toMatchObject({
        action: 'login_secret_changed', userId: null, ipAddress: null, details: { accounts: before.users.length },
      })

      // Still the old secrets: nobody can log in, and the check at the start of the site finds it
      expect(await logIn(person)).toBe('auth.invalidCredentials')
      expect((await db.siteState.findUniqueOrThrow({ where: { name: 'secret_check' } })).value).not.toBe(secretCheckValue())
      useExtra(...extra)
      expect(await logIn(person)).toBe(true)
      expect(await logIn(deactivated)).toBe('auth.accountInactive')
      expect((await db.siteState.findUniqueOrThrow({ where: { name: 'secret_check' } })).value).toBe(secretCheckValue())
      current = extra
    }
    // Not with the first secret alone, and not in another order
    for (const wrong of [[], [first], [second], [second, first]]) {
      useExtra(...wrong)
      expect(await logIn(person)).toBe('auth.invalidCredentials')
    }
  })

  it('still refuses a second account with the same ID number, and accepts a new one', async () => {
    current = [...current, newSecret()]
    expect((await addSecret(current)).status).toBe(0)
    useExtra(...current)
    const actor = { id: (await createUser(newPerson(), { role: 'ADMIN' })).id, ipAddress: null }
    const create = ({ phoneNumber, idNumber }: Person) =>
      createAccount(actor, { fullName: 'طالب جديد', role: 'STUDENT', phoneNumber, idNumber })
    expect(await create({ ...newPerson(), idNumber: person.idNumber })).toMatchObject({ success: false })
    const added = newPerson()
    expect(await create(added)).toMatchObject({ success: true })
    expect([await logIn(added), await logIn(person)]).toEqual([true, true])
  })

  it('says that the change is already done when it runs again', async () => {
    current = [...current, newSecret()]
    expect((await addSecret(current)).status).toBe(0)
    await expectRefused('The database already uses this secret', current)
  })

  it('changes nothing when the connection breaks at the end', async () => {
    // The last thing before the end is the audit entry
    await ownerDb.$executeRaw`
      CREATE FUNCTION break_connection() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN PERFORM pg_terminate_backend(pg_backend_pid()); RETURN NEW; END'`
    await ownerDb.$executeRaw`CREATE TRIGGER break_connection BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION break_connection()`
    try {
      await expectRefused('Either everything was changed or nothing', [...current, newSecret()])
    } finally {
      await ownerDb.$executeRaw`DROP TRIGGER break_connection ON audit_logs`
      await ownerDb.$executeRaw`DROP FUNCTION break_connection`
    }
    expect(await logIn(person)).toBe(true)
  })

  it('refuses while another connection of the site is open', () =>
    expectRefused('Another connection of the app role is open', [...current, newSecret()], { keepOpen: true }))

  it('does not wait long for another program that reads the accounts, for example a backup', async () => {
    await ownerDb.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT count(*) FROM users`
      const { status, stderr } = await runScript('add-secret', {
        env: { HMAC_SECRET_EXTRA: [...current, newSecret()].join(',') }, input: `${await readDatabaseName(tx)}\n`,
      })
      expect(stderr).toContain('Failed: 55P03') // lock_not_available
      expect(status).toBe(1)
    }, { timeout: 20_000 })
    expect(await logIn(person)).toBe(true)
  })

  it('refuses wrong secrets', async () => {
    const secret = newSecret()
    await expectRefused('HMAC_SECRET_EXTRA is empty', [])
    await expectRefused('is not the one of this database', [...current, secret], { env: { HMAC_SECRET: newSecret() } })
    await expectRefused('is not the one of this database', [...current, newSecret(), secret]) // Two at once
    await expectRefused('is not the one of this database', [...current.slice(1), secret]) // One of the old ones is missing
    await expectRefused('must not have the same secret twice', [...current, current.at(-1)!])
    await expectRefused('must not have the same secret twice', [...current, process.env.HMAC_SECRET!])
    await expectRefused('must be secrets of at least 32 characters', [...current, 'a-short-secret'])
    await expectRefused('HMAC_SECRET is missing', [secret], { env: { HMAC_SECRET: '' } })
  })

  it('refuses another name than the one of the database, no name, and a secret as an argument', async () => {
    const secret = newSecret()
    for (const answer of ['', 'yes', 'alakademia']) await expectRefused('This is not the name of the database', [...current, secret], { answer })
    await expectRefused('Usage: npm run add-secret', current, { args: [secret] })
  })

  it('refuses a database without a check value, because nobody knows whether the old secrets are right', async () => {
    await ownerDb.siteState.deleteMany()
    await expectRefused('The database has no check value of the secret', [...current, newSecret()])
  })
})

it('gives the same values as a new account would get', () => {
  const [a, b, c] = [newSecret(), newSecret(), newSecret()]
  expect(wrapHmac(wrapHmac(hmacWithSecrets('123456789', [a]), b), c)).toBe(hmacWithSecrets('123456789', [a, b, c]))
})

it('reads the rows of a part only once', async () => {
  const seen: string[] = []
  await db.$transaction(async (tx) => {
    await changeIdNumberHmacs(tx, (hmac) => (seen.push(hmac), hmac))
  })
  expect(seen.length).toBe((await db.user.count()) + (await db.loginAttempt.count()))
})
