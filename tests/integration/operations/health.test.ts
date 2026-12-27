import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as getAlarms } from '@/app/api/health/alarms/route'
import { GET as getHealth } from '@/app/api/health/route'
import { db } from '@/lib/db'
import * as queries from '@/lib/db/queries/operations'
import { startBuiltServer } from '../setup/built-server'
import { startDatabaseProxy } from '../setup/database-proxy'
import { ownerDb } from '../setup/owner-db'
import { siteDatabaseUrl } from '../setup/test-db'

// The last test needs `npm run build`

// The real functions, with their calls recorded
vi.mock('@/lib/db/queries/operations', { spy: true })

const { readAlarmFacts } = vi.mocked(queries)
const questions = () => readAlarmFacts.mock.calls.length
let now = Date.now()

const saveBackupNote = (savedAt: Date) =>
  ownerDb.backupNote.upsert({ where: { name: 'database' }, create: { name: 'database', bytes: 1, savedAt }, update: { savedAt } })

beforeEach(async () => {
  now += 60 * 60 * 1000 // After the kept answer of the test before
  vi.useFakeTimers({ toFake: ['Date'], now })
  readAlarmFacts.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  await saveBackupNote(new Date(now))
})
afterEach(() => vi.useRealTimers())

async function read(response: Response) {
  return { status: response.status, text: await response.text(), cache: response.headers.get('cache-control') }
}
const GOOD = { status: 200, text: 'ok', cache: 'no-store' }
const BAD = { status: 503, text: 'alarm', cache: 'no-store' }

it('/api/health says ok and never asks the database', async () => {
  const query = vi.spyOn(db, '$queryRaw')
  expect(await read(await getHealth())).toEqual(GOOD)
  expect(query).not.toHaveBeenCalled()
})

describe('/api/health/alarms', () => {
  it('says ok without an alarm, and only "alarm" with one', async () => {
    expect(await read(await getAlarms())).toEqual(GOOD)
    await ownerDb.backupNote.deleteMany()
    vi.setSystemTime(now + 30_000)
    expect(await read(await getAlarms())).toEqual(BAD)
  })

  it('asks the database once for 100 requests at once, and again after 30 seconds', async () => {
    const hundred = async () => {
      const answers = await Promise.all(Array.from({ length: 100 }, async () => read(await getAlarms())))
      expect(answers).toEqual(Array(100).fill(GOOD))
    }
    await hundred()
    expect(questions()).toBe(1)
    vi.setSystemTime(now + 29_999)
    await hundred()
    expect(questions()).toBe(1)
    vi.setSystemTime(now + 30_000)
    await hundred()
    expect(questions()).toBe(2)
  })

  it('keeps a failure for 30 seconds too', async () => {
    readAlarmFacts.mockRejectedValueOnce(new Error('phone 0599123456'))
    expect(await read(await getAlarms())).toEqual(BAD)
    expect(await read(await getAlarms())).toEqual(BAD)
    expect(questions()).toBe(1)
    vi.setSystemTime(now + 30_000)
    expect(await read(await getAlarms())).toEqual(GOOD)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('0599123456')
  })

  it('answers after 5 seconds when the database says nothing, without a second question', async () => {
    let end = () => {}
    readAlarmFacts.mockImplementationOnce(() => new Promise((_, reject) => { end = () => reject(new Error('gone')) }))
    const start = performance.now()
    expect(await read(await getAlarms())).toEqual(BAD)
    expect(performance.now() - start).toBeLessThan(6_000)
    vi.setSystemTime(now + 30_000)
    expect(await read(await getAlarms())).toEqual(BAD)
    expect(questions()).toBe(1)

    end()
    await new Promise((resolve) => setTimeout(resolve, 10))
    vi.setSystemTime(now + 60_000)
    expect(await read(await getAlarms())).toEqual(GOOD)
  }, 20_000)
})

it('works on the built site without a login, also when the database is off or says nothing', async () => {
  vi.useRealTimers()
  await saveBackupNote(new Date())
  const database = await startDatabaseProxy({ mode: 'refuse' })
  const server = await startBuiltServer({ DATABASE_URL: database.through(siteDatabaseUrl()) })
  const headers = { 'x-real-ip': '10.7.0.2' }
  const ask = async (path: string, init: RequestInit = {}) => {
    const start = performance.now()
    const response = await fetch(server.url + path, { ...init, headers })
    return { ...(await read(response)), ms: performance.now() - start }
  }
  try {
    for (const mode of ['refuse', 'silent'] as const) {
      database.set(mode)
      const health = await ask('/api/health')
      expect(health).toMatchObject({ status: 200, text: 'ok' })
      expect(health.cache).toContain('no-store')
      expect(health.ms).toBeLessThan(1_000)
      const alarms = await ask('/api/health/alarms')
      expect(alarms).toMatchObject({ status: 503, text: 'alarm' })
      expect(alarms.cache).toContain('no-store')
      expect(alarms.ms).toBeLessThan(6_000)
      // The kept failure ends, so that the next round asks the silent database
      if (mode === 'refuse') await new Promise((resolve) => setTimeout(resolve, 30_100))
    }
    expect((await ask('/api/health/alarms', { method: 'POST' })).status).toBe(405)

    database.set('forward')
    await vi.waitFor(async () => {
      expect(await ask('/api/health/alarms')).toMatchObject({ status: 200, text: 'ok' })
    }, { timeout: 40_000, interval: 1_000 })
    expect(server.output()).toContain('The alarms cannot be read')
    expect(server.output()).toContain('The alarms can be read again')
    expect(server.output()).not.toMatch(/127\.0\.0\.1|alakademia_/)
  } finally {
    await server.stop()
    await database.stop()
  }
}, 120_000)
