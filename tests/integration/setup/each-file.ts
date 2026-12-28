import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, expect } from 'vitest'
import { db } from '@/lib/db'
import { giveSiteRights } from './cluster'
import { queryFaults } from './one-query-at-a-time'
import { ownerDb } from './owner-db'
import { recreateDatabase, siteDatabaseUrl, templateDatabase, testDatabase } from './test-db'

// App code that uses `db` connects here, whatever DATABASE_URL was before
process.env.DATABASE_URL = siteDatabaseUrl()
process.env.HMAC_SECRET = 'only-for-tests-'.padEnd(32, 'x')
// Never .storage, which has the files of the development site
const storageDir = mkdtempSync(join(tmpdir(), 'alakademia_test_storage_'))
process.env.STORAGE_DRIVER = 'local'
process.env.STORAGE_LOCAL_DIR = storageDir

beforeAll(async () => {
  await recreateDatabase(testDatabase().url, templateDatabase().url)
  // The tables have their rights from the template. The rights of the database itself are not copied
  if (process.env.TEST_SITE_DATABASE_URL) await giveSiteRights(testDatabase().url)
})

const noQueryFaults = () => expect(queryFaults(), 'queries that were sent at once in one transaction').toEqual([])
afterEach(noQueryFaults)

// An open connection would block the DROP DATABASE of the next file
afterAll(async () => {
  await db.$disconnect()
  await ownerDb.$disconnect()
  rmSync(storageDir, { recursive: true, force: true })
  noQueryFaults() // Also of the hooks
})
