import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as getAlarms } from '@/app/api/health/alarms/route'
import { GET as getHealth } from '@/app/api/health/route'
import { db } from '@/lib/db'
import * as queries from '@/lib/db/queries/operations'
import { ownerDb } from '../setup/owner-db'

// tests/integration/built-alarms.test.ts asks the production build, also without a database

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
