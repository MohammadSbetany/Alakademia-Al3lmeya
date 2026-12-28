import { clearCookies, redirectOf } from '../setup/next-mocks'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import { db } from '@/lib/db'
import * as queries from '@/lib/db/queries/operations'
import { cleanLoginRecords } from '@/lib/operations'
import { ownerDb } from '../setup/owner-db'
import { comeFrom, createUser, formData, newPerson } from '../setup/people'

// The real functions, with their calls recorded
vi.mock('@/lib/db/queries/operations', { spy: true })

const NOW = new Date('2027-03-15T10:20:30.123Z')
const DAY = 24 * 60 * 60 * 1000
const before = (days: number, ms = 0) => new Date(NOW.getTime() - days * DAY - ms)
const YEAR_AGO = new Date('2026-03-15T10:20:30.123Z')

const newAttempt = (attemptedAt: Date, successful: boolean | null, name = 'x') =>
  db.loginAttempt.create({ data: { phoneNumber: name, idNumberHmac: 'x', attemptedAt, successful } })
const newLock = (identifier: string, lockedUntil: Date) => db.rateLimitLock.create({ data: { identifier, lockedUntil } })
async function newSession(expiresAt: Date) {
  const { id: userId } = await createUser(newPerson())
  return (await db.session.create({ data: { userId, tokenHash: userId, expiresAt } })).id
}
const manyFailures = (count: number, now = NOW) => db.$executeRaw`
  INSERT INTO login_attempts (id, phone_number, id_number_hmac, attempted_at, successful)
  SELECT gen_random_uuid(), 'many', 'x', ${now}::timestamptz - interval '31 days' - i * interval '1 second', CASE WHEN i % 2 = 0 THEN false END
  FROM generate_series(1, ${count}) i`
const names = async () => (await db.loginAttempt.findMany({ orderBy: { phoneNumber: 'asc' } })).map(({ phoneNumber }) => phoneNumber)
const savedTime = async () => (await db.siteState.findUnique({ where: { name: 'cleanup' } }))?.updatedAt ?? null
const calls = (name: 'deleteOldFailures') => vi.mocked(queries[name]).mock.calls.length

let log: ReturnType<typeof vi.spyOn>
beforeAll(() => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  log = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterAll(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
beforeEach(async () => {
  clearCookies()
  vi.clearAllMocks()
  await db.loginAttempt.deleteMany()
  await db.rateLimitLock.deleteMany()
  await db.session.deleteMany()
  await ownerDb.siteState.deleteMany()
})

it('deletes each kind exactly after its limit, and never the audit log', async () => {
  await newAttempt(before(30), false, 'a failed one, 30 days')
  await newAttempt(before(30, 1), false, 'too old, failed')
  await newAttempt(before(30), null, 'b unfinished one, 30 days')
  await newAttempt(before(30, 1), null, 'too old, unfinished')
  await newAttempt(YEAR_AGO, true, 'c successful one, 12 months')
  await newAttempt(new Date(YEAR_AGO.getTime() - 1), true, 'too old, successful')
  await newAttempt(before(0), false, 'd now')
  await newLock('active', new Date(NOW.getTime() + 1))
  await newLock('ended a day ago', before(1))
  await newLock('too old', before(1, 1))
  const valid = await newSession(new Date(NOW.getTime() + 1))
  const ends = await newSession(NOW)
  const ended = await newSession(before(400))
  await db.auditLog.create({ data: { action: 'login_failed', details: {}, createdAt: before(4000) } })

  await cleanLoginRecords(NOW)

  expect(await names()).toEqual(['a failed one, 30 days', 'b unfinished one, 30 days', 'c successful one, 12 months', 'd now'])
  expect((await db.rateLimitLock.findMany({ orderBy: { identifier: 'asc' } })).map(({ identifier }) => identifier)).toEqual(['active', 'ended a day ago'])
  expect((await db.session.findMany()).map(({ id }) => id)).toEqual([valid])
  expect([ends, ended]).not.toContain(valid)
  expect(await db.auditLog.count({ where: { createdAt: before(4000) } })).toBe(1)
  expect(await savedTime()).toEqual(NOW)
  expect(log).not.toHaveBeenCalled()
})

it('deletes 12,000 rows in three rounds of at most 5,000', async () => {
  await manyFailures(12_000)
  await newAttempt(before(1), false, 'new')
  await cleanLoginRecords(NOW)
  expect(calls('deleteOldFailures')).toBe(3)
  const results = await Promise.all(vi.mocked(queries.deleteOldFailures).mock.results.map(({ value }) => value))
  expect(results).toEqual([5000, 5000, 2000])
  expect(await names()).toEqual(['new'])
})

it('two runs at the same moment end without an error and delete everything', async () => {
  await manyFailures(12_000)
  await Promise.all([cleanLoginRecords(NOW), cleanLoginRecords(new Date(NOW.getTime() + 1))])
  expect(log).not.toHaveBeenCalled()
  expect(await names()).toEqual([])
  // The later one stays, whichever saved last
  expect(await savedTime()).toEqual(new Date(NOW.getTime() + 1))
})

it('replaces a time of a clock that was far ahead, so that the alarm can end', async () => {
  await cleanLoginRecords(new Date(NOW.getTime() + 2 * 3_600_000))
  await cleanLoginRecords(NOW)
  expect(await savedTime()).toEqual(NOW)
})

it('does not wait for a row that somebody is changing, and takes it the next time', async () => {
  await newAttempt(before(40), false, 'busy')
  await newAttempt(before(40), false, 'free')
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM login_attempts WHERE phone_number = 'busy' FOR UPDATE`
    await cleanLoginRecords(NOW)
    expect(await names()).toEqual(['busy'])
  })
  await cleanLoginRecords(NOW)
  expect(await names()).toEqual([])
})

it('a part that fails: the others go on, the log has no data, and no time is saved', async () => {
  await newAttempt(before(40), false)
  await newLock('old', before(2))
  await newSession(before(2))
  await ownerDb.$executeRaw`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    RAISE EXCEPTION 'phone 0599123456 of %', OLD.identifier; END $$`
  await ownerDb.$executeRaw`CREATE TRIGGER refuse BEFORE DELETE ON rate_limit_locks FOR EACH ROW EXECUTE FUNCTION refuse()`
  try {
    await cleanLoginRecords(NOW)
  } finally {
    await ownerDb.$executeRaw`DROP TRIGGER refuse ON rate_limit_locks`
  }
  expect([await db.loginAttempt.count(), await db.rateLimitLock.count(), await db.session.count()]).toEqual([0, 1, 0])
  expect(log).toHaveBeenCalledTimes(1)
  expect(log.mock.calls.join()).toContain('The cleanup of login locks failed: ')
  expect(log.mock.calls.join()).not.toMatch(/0599123456|old/)
  expect(await savedTime()).toBeNull()

  // The next run does it
  await cleanLoginRecords(NOW)
  expect(await db.rateLimitLock.count()).toBe(0)
  expect(await savedTime()).toEqual(NOW)
})

it('the limits of the login count on after a cleanup: the fifth failure still locks, and the lock stays', async () => {
  const person = newPerson()
  await createUser(person)
  comeFrom(person.ipAddress)
  const { phoneNumber } = person
  // The same wrong ID number each time
  const wrong = newPerson().idNumber
  const fail = () => loginUser(null, formData({ phoneNumber, idNumber: wrong }))
  for (let i = 0; i < 4; i++) expect(await fail()).toMatchObject({ success: false })
  await cleanLoginRecords(new Date())
  expect(await db.loginAttempt.count({ where: { phoneNumber, successful: false } })).toBe(4)
  expect(await db.rateLimitLock.count()).toBe(0)

  await fail()
  const locks = () => db.rateLimitLock.findMany({ select: { identifier: true, lockedUntil: true } })
  const made = await locks()
  expect(made.map(({ identifier }) => identifier.split(':')[0])).toEqual(['phone-id'])
  expect(made[0].lockedUntil.getTime()).toBeGreaterThan(Date.now())
  await cleanLoginRecords(new Date())
  expect(await locks()).toEqual(made)
})

it('people log in while it runs', async () => {
  const [person, stranger] = [newPerson(), newPerson()]
  const user = await createUser(person)
  // An old session of this person, which the cleanup and the login want at the same moment
  await db.session.create({ data: { userId: user.id, tokenHash: 'old', expiresAt: before(400) } })
  await manyFailures(12_000, new Date()) // The login uses the real time

  const run = cleanLoginRecords(new Date())
  const login = async ({ ipAddress, phoneNumber, idNumber }: typeof person) => {
    comeFrom(ipAddress)
    return redirectOf(() => loginUser(null, formData({ phoneNumber, idNumber })))
  }
  expect(await login(person)).toBe('/student/dashboard')
  expect(await login(stranger)).toBeNull()
  await run

  const session = await db.session.findUniqueOrThrow({ where: { userId: user.id } })
  expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now())
  expect((await db.loginAttempt.findMany({ orderBy: { attemptedAt: 'asc' } })).map(({ successful }) => successful)).toEqual([true, false])
  expect(log).not.toHaveBeenCalled()
})
