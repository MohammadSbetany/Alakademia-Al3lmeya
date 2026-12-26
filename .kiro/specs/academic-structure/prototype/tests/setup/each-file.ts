import { afterAll, beforeAll } from 'vitest'
import { db } from '@/lib/db'
import { recreateDatabase, templateDatabase, testDatabase } from './test-db'

// App code that uses `db` connects here, whatever DATABASE_URL was before
process.env.DATABASE_URL = testDatabase().url
process.env.HMAC_SECRET = 'only-for-tests-'.padEnd(32, 'x')

beforeAll(async () => {
  await recreateDatabase(testDatabase().url, templateDatabase().url)
})

// An open connection would block the DROP DATABASE of the next file
afterAll(async () => {
  await db.$disconnect()
})
