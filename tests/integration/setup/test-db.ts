import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'

const DEFAULT_URL = 'postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test'
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
// PostgreSQL silently cuts names after 63 characters
const TEST_NAME = /^(?=.{1,63}$)alakademia_test[a-z0-9_]*$/

export type TestDatabase = { name: string; url: string }

// The errors never contain the URL, because it holds a password
export function checkTestDatabase(rawUrl: string): TestDatabase {
  const url = URL.parse(rawUrl)
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol)) {
    throw new Error('Refused test database: not a valid postgresql:// URL')
  }
  // The driver lets ?host= and ?database= replace the host and name that are checked below
  if (url.search || url.hash) {
    throw new Error('Refused test database: the URL must not have a query string or a fragment')
  }
  if (!LOCAL_HOSTS.includes(url.hostname)) {
    throw new Error('Refused test database: the host must be localhost, 127.0.0.1 or ::1')
  }
  const name = url.pathname.slice(1)
  if (!TEST_NAME.test(name)) {
    throw new Error(
      'Refused test database: the name must start with alakademia_test, use only a-z, 0-9 and _, and have at most 63 characters'
    )
  }
  return { name, url: url.href }
}

export function testDatabase(): TestDatabase {
  return checkTestDatabase(process.env.TEST_DATABASE_URL || DEFAULT_URL)
}

/**
 * How the site itself connects. With `npm run test:app-role` it has only the rights of the app role, in the cluster that
 * global-setup.ts started. Otherwise it is the owner of the tables, like on the computer of a developer.
 */
export function siteDatabaseUrl(): string {
  return process.env.TEST_SITE_DATABASE_URL || testDatabase().url
}

export function templateDatabase(): TestDatabase {
  return checkTestDatabase(`${testDatabase().url}_template`)
}

export async function dropDatabase(rawUrl: string): Promise<void> {
  const { name, url } = checkTestDatabase(rawUrl)
  await runOnServer(url, [`DROP DATABASE IF EXISTS ${quote(name)}`])
}

/** `force` ends the connections of others. Without it an open connection is an error, so a test that forgets one is noticed */
export async function recreateDatabase(rawUrl: string, rawTemplateUrl?: string, { force = false } = {}): Promise<void> {
  const { name, url } = checkTestDatabase(rawUrl)
  const template = rawTemplateUrl ? checkTestDatabase(rawTemplateUrl).name : 'template1'
  await runOnServer(url, [
    `DROP DATABASE IF EXISTS ${quote(name)}${force ? ' WITH (FORCE)' : ''}`,
    `CREATE DATABASE ${quote(name)} TEMPLATE ${quote(template)}`,
  ])
}

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`
}

// A database cannot be dropped from inside itself, so this connects to the `postgres` database
async function runOnServer(testUrl: string, statements: string[]): Promise<void> {
  const url = new URL(testUrl)
  url.pathname = '/postgres'
  const server = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }) })
  try {
    for (const statement of statements) await server.$executeRawUnsafe(statement)
  } finally {
    await server.$disconnect()
  }
}
