import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll } from 'vitest'
import { db } from '@/lib/db'
import { recreateDatabase, templateDatabase, testDatabase } from './test-db'

// App code that uses `db` connects here, whatever DATABASE_URL was before
process.env.DATABASE_URL = testDatabase().url
process.env.HMAC_SECRET = 'only-for-tests-'.padEnd(32, 'x')
// Never .storage, which has the files of the development site
const storageDir = mkdtempSync(join(tmpdir(), 'alakademia_test_storage_'))
process.env.STORAGE_DRIVER = 'local'
process.env.STORAGE_LOCAL_DIR = storageDir

beforeAll(async () => {
  await recreateDatabase(testDatabase().url, templateDatabase().url)
})

// An open connection would block the DROP DATABASE of the next file
afterAll(async () => {
  await db.$disconnect()
  rmSync(storageDir, { recursive: true, force: true })
})
