import { clearCookies } from '../setup/next-mocks'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import { onRequestError } from '@/instrumentation'
import { db } from '@/lib/db'
import * as queries from '@/lib/db/queries/operations'
import { currentAlarms, type AlarmName } from '@/lib/operations'
import { computeIdNumberHmac, getTrustedIpAddress, logUnexpectedError } from '@/lib/security'
import { findSecrets } from '../setup/no-secrets'
import { ownerDb } from '../setup/owner-db'
import { comeFrom, createUser, formData, idNumbers, newPerson } from '../setup/people'

// The real functions, with their calls recorded
vi.mock('@/lib/db/queries/operations', { spy: true })

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const NAMES: AlarmName[] = ['failedLogins', 'adminAttack', 'errors', 'backup', 'cleanup', 'configuration']
// Each test is a day after the one before, so nothing that is in the memory of the server is left
let now = new Date('2027-03-15T10:20:30.123Z').getTime()
const ago = (ms: number) => new Date(now - ms)
let uptime: ReturnType<typeof vi.spyOn>

const memory = globalThis as typeof globalThis & { siteAlarms: { since: object }; lastErrors?: number[] }
const saveBackup = (savedAt: Date) =>
  ownerDb.backupNote.upsert({ where: { name: 'database' }, create: { name: 'database', bytes: 1, savedAt }, update: { savedAt } })
const saveCleanup = (updatedAt: Date) =>
  db.siteState.upsert({ where: { name: 'cleanup' }, create: { name: 'cleanup', value: '', updatedAt }, update: { updatedAt } })
const failures = (count: number, lastAt: Date, successful: boolean | null = false) => db.$executeRaw`
  INSERT INTO login_attempts (id, phone_number, id_number_hmac, attempted_at, successful)
  SELECT gen_random_uuid(), '0599123456', 'x', ${lastAt}::timestamptz - i * interval '1 second', ${successful}::boolean
  FROM generate_series(0, ${count - 1}) i`
/** A lock lasts 15 minutes */
const lock = (identifier: string, madeAt: Date) =>
  db.rateLimitLock.create({ data: { identifier, lockedUntil: new Date(madeAt.getTime() + 15 * MINUTE) } })

/** The active alarms, with the time since when */
async function active(): Promise<Partial<Record<AlarmName, Date>>> {
  const alarms = await currentAlarms({ fresh: true })
  expect(alarms!.map(({ name }) => name)).toEqual(NAMES)
  return Object.fromEntries(alarms!.flatMap(({ name, since }) => (since ? [[name, since]] : [])))
}
const lines = () => [console.error, console.log].flatMap((print) => vi.mocked(print).mock.calls.flat()).map(String)

beforeAll(() => { vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip') })
beforeEach(async () => {
  now += 24 * HOUR
  vi.useFakeTimers({ toFake: ['Date'], now })
  uptime = vi.spyOn(process, 'uptime').mockReturnValue(60)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  memory.siteAlarms.since = {}
  memory.lastErrors = undefined
  clearCookies()
  await db.loginAttempt.deleteMany()
  await db.rateLimitLock.deleteMany()
  await saveBackup(ago(0))
  await saveCleanup(ago(0))
})
afterEach(() => {
  vi.stubEnv('NODE_ENV', 'test')
  vi.stubEnv('OWNER_DATABASE_URL', undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('has no alarm when everything is good', async () => {
  expect(await active()).toEqual({})
  expect(lines()).toEqual([])
})

describe('many failed logins', () => {
  it('starts with 300 failures in one hour, and counts nothing else', async () => {
    await failures(299, ago(MINUTE))
    await failures(300, ago(MINUTE), true)
    await failures(300, ago(MINUTE), null)
    await failures(300, ago(HOUR))
    expect(await active()).toEqual({})
    await failures(1, ago(2 * MINUTE))
    expect(await active()).toEqual({ failedLogins: ago(MINUTE) })
  })

  it('starts with a lock of an address, for an hour', async () => {
    await lock('ip:10.0.0.1', ago(HOUR - 1))
    expect(await active()).toEqual({ failedLogins: ago(HOUR - 1) })
    vi.setSystemTime(now + 1)
    expect(await active()).toEqual({})
  })
})

describe('an attack on an admin', () => {
  it('starts with a lock of the phone number or of the ID number of an active admin, for an hour', async () => {
    for (const kind of ['phone', 'id'] as const) {
      const person = newPerson()
      await createUser(person, { role: 'ADMIN' })
      const { id } = await lock(kind === 'phone' ? `phone:${person.phoneNumber}` : `id:${computeIdNumberHmac(person.idNumber)}`, ago(HOUR - 1))
      expect(await active()).toEqual({ adminAttack: ago(HOUR - 1) })
      vi.setSystemTime(now + 1)
      expect(await active()).toEqual({})
      vi.setSystemTime(now)
      await db.rateLimitLock.delete({ where: { id } })
    }
  })

  it('is not the lock of an admin who mistypes, of a student, or of the shared phone number of a deactivated admin', async () => {
    const admin = newPerson()
    const student = newPerson()
    const former = newPerson()
    await createUser(admin, { role: 'ADMIN' })
    await createUser(student)
    await createUser(former, { role: 'ADMIN', deactivated: true })
    await createUser(newPerson({ phoneNumber: former.phoneNumber }))
    await lock(`phone-id:${admin.phoneNumber}:${computeIdNumberHmac(admin.idNumber)}`, ago(MINUTE))
    for (const person of [student, former]) {
      await lock(`phone:${person.phoneNumber}`, ago(MINUTE))
      await lock(`id:${computeIdNumberHmac(person.idNumber)}`, ago(MINUTE))
    }
    expect(await active()).toEqual({})
    // The same phone number belongs to an active admin too
    await createUser(newPerson({ phoneNumber: student.phoneNumber }), { role: 'ADMIN' })
    expect(Object.keys(await active())).toEqual(['adminAttack'])
  })

  it('is noticed after 20 real wrong logins, without a number in the log', async () => {
    const admin = newPerson()
    await createUser(admin, { role: 'ADMIN' })
    comeFrom(admin.ipAddress)
    for (let i = 0; i < 20; i++) {
      expect(await active()).toEqual({})
      const { phoneNumber, idNumber } = newPerson({ phoneNumber: admin.phoneNumber })
      expect(await loginUser(null, formData({ phoneNumber, idNumber }))).toMatchObject({ success: false })
    }
    const alarms = await currentAlarms({ fresh: true })
    expect(alarms!.filter(({ since }) => since).map(({ name }) => name)).toEqual(['adminAttack'])
    for (const text of [JSON.stringify(alarms), lines().join('\n')]) {
      expect(findSecrets(text, { idNumbers })).toEqual([])
      for (const value of [admin.phoneNumber, admin.ipAddress, 'مستخدم']) expect(text).not.toContain(value)
    }
  })
})

describe('server errors', () => {
  const fail = () => logUnexpectedError('Test:', new Error('x'))
  const failInNext = () => onRequestError(new Error('x'), { path: '/?phone=0599123456', method: 'GET', headers: {} }, {
    routerKind: 'App Router', routePath: '/x', routeType: 'render', renderSource: 'react-server-components', revalidateReason: undefined,
  })

  it('starts with ten errors within 15 minutes, and ends when they are older', async () => {
    fail()
    vi.setSystemTime(now + MINUTE)
    for (let i = 0; i < 8; i++) (i % 2 ? fail : failInNext)()
    expect(await active()).toEqual({})
    vi.setSystemTime(now + 15 * MINUTE - 1)
    fail()
    await saveBackup(new Date())
    expect(await active()).toEqual({ errors: new Date(now + 15 * MINUTE - 1) })
    vi.setSystemTime(now + 15 * MINUTE)
    expect(await active()).toEqual({})
  })

  it('does not count ten errors in a longer time', async () => {
    fail()
    vi.setSystemTime(now + 15 * MINUTE)
    for (let i = 0; i < 9; i++) fail()
    expect(await active()).toEqual({})
  })
})

it('the backup is missing after 3 hours, or when there was none', async () => {
  await saveBackup(ago(3 * HOUR))
  expect(await active()).toEqual({})
  await saveBackup(ago(3 * HOUR + 1))
  expect(await active()).toEqual({ backup: ago(1) })
  await saveBackup(ago(0))
  expect(await active()).toEqual({})
  await ownerDb.backupNote.deleteMany()
  // The notes of single files and days are not a finished backup of the last hours
  await ownerDb.backupNote.create({ data: { name: 'daily:2027-03-15', bytes: 1, savedAt: ago(0) } })
  expect(await active()).toEqual({ backup: ago(MINUTE) }) // Since the start of the server, a minute ago
  vi.stubEnv('NODE_ENV', 'development') // Nobody makes a backup there
  expect(await active()).toEqual({})
})

it('the cleanup is missing after 3 hours, or when there was none since a start 3 hours ago', async () => {
  await saveCleanup(ago(3 * HOUR))
  expect(await active()).toEqual({})
  await saveCleanup(ago(3 * HOUR + 1))
  expect(await active()).toEqual({ cleanup: ago(1) })
  await ownerDb.siteState.deleteMany()
  uptime.mockReturnValue(3 * 60 * 60)
  expect(await active()).toEqual({})
  uptime.mockReturnValue(3 * 60 * 60 + 60)
  expect(await active()).toEqual({ cleanup: ago(MINUTE) })
  vi.stubEnv('NODE_ENV', 'development') // The site was off since yesterday
  await saveCleanup(ago(20 * HOUR))
  expect(await active()).toEqual({})
})

it('a time in the future is an alarm too: a computer with a wrong clock saved it, and it would hide missing backups for months', async () => {
  // Two computers never agree to the second
  await saveBackup(ago(-5 * MINUTE))
  await saveCleanup(ago(-5 * MINUTE))
  expect(await active()).toEqual({})
  await saveBackup(ago(-5 * MINUTE - 1))
  await saveCleanup(ago(-5 * MINUTE - 1))
  expect(await active()).toEqual({ backup: ago(0), cleanup: ago(0) })
})

describe('the configuration', () => {
  const GOOD = {
    TimeZone: 'UTC', lock_timeout: '5s', idle_in_transaction_session_timeout: '15s', statement_timeout: '30s', jit: 'off', isSuperuser: false, ownsTables: false, changesAuditLog: false,
  }
  const state = vi.mocked(queries.readDatabaseState)

  it('is wrong for each problem of the role, and good again when somebody corrected it', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    for (const problem of [
      { TimeZone: 'Asia/Hebron' }, { lock_timeout: '0' }, { idle_in_transaction_session_timeout: '0' }, { statement_timeout: '0' },
      { isSuperuser: true }, { ownsTables: true }, { changesAuditLog: true },
    ]) {
      state.mockResolvedValueOnce({ ...GOOD, ...problem })
      expect(await active()).toEqual({ configuration: ago(0) })
      state.mockResolvedValueOnce(GOOD)
      expect(await active()).toEqual({})
    }
  })

  it('is wrong while the site knows the address of the owner', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    state.mockResolvedValue(GOOD)
    vi.stubEnv('OWNER_DATABASE_URL', 'postgresql://owner:secret@localhost/x')
    expect(await active()).toEqual({ configuration: ago(0) })
    expect(lines().join()).not.toMatch(/secret|localhost/)
    vi.stubEnv('OWNER_DATABASE_URL', '') // As in .env.example
    expect(await active()).toEqual({})
  })

  it('is wrong while the database misses a migration of this version, and good again after it was applied', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    state.mockResolvedValue(GOOD)
    const [{ name }] = await ownerDb.$queryRaw<{ name: string }[]>`SELECT max(migration_name) AS name FROM _prisma_migrations`
    try {
      await ownerDb.$executeRaw`UPDATE _prisma_migrations SET rolled_back_at = now() WHERE migration_name = ${name}`
      expect(await active()).toEqual({ configuration: ago(0) })
    } finally {
      await ownerDb.$executeRaw`UPDATE _prisma_migrations SET rolled_back_at = NULL WHERE migration_name = ${name}`
    }
    expect(await active()).toEqual({})
  })

  it('does not look at the role on the computer of a developer, who owns the tables', async () => {
    for (const mode of ['development', 'test']) {
      vi.stubEnv('NODE_ENV', mode)
      vi.stubEnv('OWNER_DATABASE_URL', 'postgresql://owner:secret@localhost/x')
      state.mockClear()
      expect(await active()).toEqual({})
      expect(state).not.toHaveBeenCalled()
    }
  })

  it('is wrong for an hour after a request without an address', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    state.mockResolvedValue(GOOD)
    expect(getTrustedIpAddress(new Headers())).toBeNull()
    expect(await active()).toEqual({ configuration: ago(0) })
    vi.setSystemTime(now + HOUR - 1)
    expect(await active()).toEqual({ configuration: ago(0) })
    vi.setSystemTime(now + HOUR)
    expect(await active()).toEqual({})
  })
})

it('a new site without any data: the missing backup is an alarm on the real site, and nothing is on the computer of a developer', async () => {
  await ownerDb.backupNote.deleteMany()
  await ownerDb.siteState.deleteMany()
  uptime.mockReturnValue(5)
  vi.mocked(queries.readDatabaseState).mockResolvedValue({
    TimeZone: 'UTC', lock_timeout: '5s', idle_in_transaction_session_timeout: '15s', statement_timeout: '30s', jit: 'off', isSuperuser: false, ownsTables: false, changesAuditLog: false,
  })
  vi.stubEnv('NODE_ENV', 'production')
  expect(Object.keys(await active())).toEqual(['backup'])
  vi.stubEnv('NODE_ENV', 'development')
  expect(await active()).toEqual({})
})

it('writes one line when an alarm starts and one when it ends, and keeps the time of the start', async () => {
  await failures(300, ago(0))
  await ownerDb.backupNote.deleteMany()
  await active()
  await failures(300, new Date(now + 30 * MINUTE))
  vi.setSystemTime(now + 40 * MINUTE)
  const later = await active()
  expect(later.failedLogins).toEqual(ago(0)) // Not the 300th failure of the newest hour
  expect(lines()).toEqual(['Alarm started: failedLogins', 'Alarm started: backup'])

  vi.setSystemTime(now + 2 * HOUR)
  await saveBackup(new Date())
  expect(await active()).toEqual({})
  expect(lines().sort()).toEqual([
    'Alarm ended: backup', 'Alarm ended: failedLogins', 'Alarm started: backup', 'Alarm started: failedLogins',
  ])
})
