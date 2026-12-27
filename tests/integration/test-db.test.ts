import { describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import {
  checkTestDatabase,
  dropDatabase,
  recreateDatabase,
  siteDatabaseUrl,
  templateDatabase,
  testDatabase,
} from './setup/test-db'

const LOGIN = 'someone:db-password'

describe('the test database guard', () => {
  it.each([
    'postgresql://localhost/alakademia_test',
    `postgresql://${LOGIN}@localhost:5432/alakademia_test_template`,
    `postgres://${LOGIN}@127.0.0.1:5432/alakademia_test2`,
    `postgresql://${LOGIN}@[::1]:5432/alakademia_test`,
  ])('accepts %s', (url) => {
    expect(checkTestDatabase(url).url).toBe(url)
  })

  it.each([
    ['the development database', `postgresql://${LOGIN}@localhost/alakademia_dev`],
    ['the prefix in the middle', `postgresql://${LOGIN}@localhost/my_alakademia_test`],
    ['the prefix after a slash', `postgresql://${LOGIN}@localhost/alakademia_dev/alakademia_test`],
    ['a path that leads elsewhere', `postgresql://${LOGIN}@localhost/alakademia_test/../alakademia_dev`],
    ['an encoded name', `postgresql://${LOGIN}@localhost/alakademia_test%2F..%2Falakademia_dev`],
    ['a quote in the name', `postgresql://${LOGIN}@localhost/alakademia_test";DROP`],
    ['another letter case', `postgresql://${LOGIN}@localhost/ALAKADEMIA_TEST`],
    ['a name PostgreSQL would cut', `postgresql://${LOGIN}@localhost/alakademia_test${'x'.repeat(49)}`],
    ['no name', `postgresql://${LOGIN}@localhost`],
  ])('refuses %s', (_case, url) => {
    expect(() => checkTestDatabase(url)).toThrow('must start with alakademia_test')
  })

  it.each([
    ['a remote host', `postgresql://${LOGIN}@db.example.com/alakademia_test`],
    ['a host that only starts like a local one', `postgresql://${LOGIN}@localhost.example.com/alakademia_test`],
    ['a local name used as the login', 'postgresql://localhost:5432@db.example.com/alakademia_test'],
    ['a list of hosts', `postgresql://${LOGIN}@localhost,db.example.com/alakademia_test`],
    ['a private network address', `postgresql://${LOGIN}@192.168.1.10/alakademia_test`],
    ['no host', 'postgresql:///alakademia_test'],
  ])('refuses %s', (_case, url) => {
    expect(() => checkTestDatabase(url)).toThrow('host must be')
  })

  it.each([
    '?host=db.example.com',
    '?database=alakademia_dev',
    '?dbname=alakademia_dev',
    '?schema=public',
    '#x',
  ])('refuses %s after the name', (suffix) => {
    const url = `postgresql://${LOGIN}@localhost/alakademia_test${suffix}`
    expect(() => checkTestDatabase(url)).toThrow('query string')
  })

  it.each(['', 'alakademia_test', 'mysql://localhost/alakademia_test', 'socket:/tmp?db=alakademia_test'])(
    'refuses %j, which is not a PostgreSQL URL',
    (url) => {
      expect(() => checkTestDatabase(url)).toThrow('not a valid')
    }
  )

  it('never puts the URL in the error', () => {
    for (const url of [`postgresql://${LOGIN}@localhost/alakademia_dev`, `${LOGIN}@localhost/x`]) {
      expect(() => checkTestDatabase(url)).toThrow(expect.not.stringContaining('db-password'))
    }
  })

  // Nothing listens on port 1, so any attempt to connect would give another error
  it('runs before anything is dropped or created', async () => {
    const dev = 'postgresql://localhost:1/alakademia_dev'
    const test = 'postgresql://localhost:1/alakademia_test'
    await expect(dropDatabase(dev)).rejects.toThrow('Refused test database')
    await expect(recreateDatabase(dev)).rejects.toThrow('Refused test database')
    await expect(recreateDatabase(test, dev)).rejects.toThrow('Refused test database')
  })
})

describe('the test database', () => {
  it('is the one that app code uses', async () => {
    const [row] = await db.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`
    expect(row.name).toBe(testDatabase().name)
    expect(row.name).toMatch(/^alakademia_test/)
  })

  it('is used by the app role with few rights, when the tests run like that', async () => {
    const [row] = await db.$queryRaw<{ role: string; owns: boolean }[]>`
      SELECT current_user::text AS role, EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user) AS owns`
    expect(row).toEqual({ role: new URL(siteDatabaseUrl()).username, owns: !process.env.TEST_APP_ROLE })
  })

  it('is empty again after it is recreated from the template', async () => {
    expect(await db.loginAttempt.count()).toBe(0)
    await db.loginAttempt.create({
      data: { phoneNumber: '0599000001', idNumberHmac: 'hmac' },
    })
    expect(await db.loginAttempt.count()).toBe(1)

    await db.$disconnect()
    await recreateDatabase(testDatabase().url, templateDatabase().url)
    expect(await db.loginAttempt.count()).toBe(0)
  })
})
