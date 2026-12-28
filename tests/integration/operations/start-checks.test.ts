import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { saveOrCompareSecret } from '@/lib/db/queries/operations'
import { checkDatabase } from '@/lib/operations'
import { secretCheckValue } from '@/lib/operations/secret-check'
import { startBuiltServer } from '../setup/built-server'
import { execute, giveSiteRights, startCluster, withClient, type Cluster } from '../setup/cluster'
import { startDatabaseProxy } from '../setup/database-proxy'
import { migrate } from '../setup/migrate'
import { ownerDb } from '../setup/owner-db'

// It needs `npm run build`

const OTHER_SECRET = 'another-secret-'.padEnd(32, 'y')
const ZONE = 'another time zone than UTC is saved for the app role'
const SECRET = 'HMAC_SECRET is not the one that this database was used with'
const CONFIGURATION = 'Configuration error: '

let cluster: Cluster
let databases = 0
beforeAll(async () => {
  cluster = await startCluster()
  await execute(cluster.url('owner', 'postgres'), 'CREATE DATABASE prepared')
  migrate(cluster.url('owner', 'prepared'))
})
afterAll(() => cluster?.stop())

async function newDatabase() {
  const name = `site_${++databases}`
  await execute(cluster.url('owner', 'postgres'), `CREATE DATABASE ${name} TEMPLATE prepared`)
  await giveSiteRights(cluster.url('owner', name))
  return name
}

const savedValues = (name: string) => withClient(cluster.url('owner', name), (owner) =>
  owner.$queryRaw<{ value: string }[]>`SELECT value FROM site_state WHERE name = 'secret_check'`)

const hasEnded = (pid: number) => expect(() => process.kill(pid, 0)).toThrow('ESRCH')

/** Everything that this start wrote, when the site stopped by itself. It must not answer a request before */
async function outputOfStop(env: Record<string, string>): Promise<string> {
  let server: Awaited<ReturnType<typeof startBuiltServer>>
  try {
    server = await startBuiltServer(env)
  } catch (error) {
    return (error as Error).message // It stopped before Next.js wrote "Ready"
  }
  try {
    await expect(fetch(`${server.url}/login`)).rejects.toThrow('fetch failed')
    await vi.waitFor(() => hasEnded(server.pid), 5_000)
  } finally {
    await server.stop()
  }
  return server.output()
}

/** Everything that this start wrote, when the site runs */
async function outputOfStart(env: Record<string, string>): Promise<string> {
  const server = await startBuiltServer(env)
  try {
    expect((await fetch(`${server.url}/login`, { headers: { 'x-real-ip': '10.7.0.1' } })).status).toBe(200)
  } finally {
    await server.stop()
  }
  return server.output()
}

describe('the start of the built site', () => {
  it('saves the check value once, starts again with the same secret, and stops with another one', async () => {
    const name = await newDatabase()
    const DATABASE_URL = cluster.url('app', name)

    const first = await outputOfStart({ DATABASE_URL })
    expect(first).toContain('The check value of HMAC_SECRET is saved now')
    const [{ value }] = await savedValues(name)
    const second = await outputOfStart({ DATABASE_URL })
    expect(second).not.toContain('check value')
    const third = await outputOfStop({ DATABASE_URL, HMAC_SECRET: OTHER_SECRET })
    expect(third).toContain(SECRET)

    expect(value).toMatch(/^[0-9a-f]{64}$/)
    expect(await savedValues(name)).toEqual([{ value }])
    for (const output of [first, second, third]) {
      expect(output).not.toContain(CONFIGURATION) // The app role with all settings
      expect(output).not.toMatch(/[0-9a-f]{64}|postgres(ql)?:|alakademia_|only-for-tests|another-secret/)
    }
  })

  it('stops with another time zone, before it saves anything', async () => {
    const name = await newDatabase()
    const pooler = await startDatabaseProxy({ dropOptions: true })
    try {
      expect(await outputOfStop({ DATABASE_URL: pooler.through(cluster.url('app', name)) })).toContain(ZONE)
      expect(await savedValues(name)).toEqual([])
    } finally {
      await pooler.stop()
    }
  })

  it('only logs what is wrong with the role and its time limits', async () => {
    const name = await newDatabase()
    await execute(cluster.url('owner', name), `ALTER ROLE CURRENT_USER SET TimeZone = 'UTC'`)
    const pooler = await startDatabaseProxy({ dropOptions: true })
    try {
      const output = await outputOfStart({ DATABASE_URL: pooler.through(cluster.url('owner', name)) })
      expect(output.split('\n').filter((line) => line.startsWith(CONFIGURATION))).toEqual([
        'Configuration error: the app role owns the database or something in it, or belongs to the role that does',
        'Configuration error: the app role can change the audit log',
        'Configuration error: a time limit of the app role is 0 in this database',
      ])
    } finally {
      await pooler.stop()
    }
  })

  it('says when a migration is missing, and when the database is newer than this version', async () => {
    const name = await newDatabase()
    const DATABASE_URL = cluster.url('app', name)
    const linesOf = async () => (await outputOfStart({ DATABASE_URL })).split('\n').filter((line) => line.startsWith(CONFIGURATION))
    await execute(cluster.url('owner', name), `INSERT INTO _prisma_migrations (id, checksum, migration_name, finished_at)
      VALUES ('newer', '', '29990101000000_newer', now())`)
    expect(await linesOf()).toEqual([
      'Configuration error: the database has a migration that this version of the site does not know. Start the newest version',
    ])
    await execute(cluster.url('owner', name), `DELETE FROM _prisma_migrations
      WHERE migration_name >= (SELECT max(migration_name) FROM _prisma_migrations WHERE id <> 'newer')`)
    expect(await linesOf()).toEqual([
      'Configuration error: the database does not have all migrations of this version. Run npm run db:deploy',
    ])
  })

  it('works without a database, also with one that never answers, and finds a wrong secret as soon as it answers', async () => {
    const name = await newDatabase()
    await outputOfStart({ DATABASE_URL: cluster.url('app', name) })
    const [off, frozen] = await Promise.all([startDatabaseProxy({ mode: 'refuse' }), startDatabaseProxy({ mode: 'silent' })])
    const start = (proxy: typeof off) =>
      startBuiltServer({ DATABASE_URL: proxy.through(cluster.url('app', name)), HMAC_SECRET: OTHER_SECRET })
    const servers = await Promise.all([start(off), start(frozen)])
    try {
      for (const { url, output } of servers) {
        expect((await fetch(`${url}/login`)).status).toBe(200)
        expect(output()).toContain('The database could not be checked')
        expect(output()).not.toMatch(/127\.0\.0\.1|alakademia_/)
      }
      off.set('forward')
      frozen.set('forward')
      await vi.waitFor(() => {
        for (const { pid, output } of servers) {
          expect(output()).toContain(SECRET)
          hasEnded(pid)
        }
      }, { timeout: 80_000, interval: 500 })
    } finally {
      await Promise.all([...servers, off, frozen].map((each) => each.stop()))
    }
  }, 120_000)
})

describe('checkDatabase()', () => {
  beforeEach(async () => {
    await ownerDb.siteState.deleteMany()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  it('two first starts at once: one saves the value, the other one compares', async () => {
    expect(await Promise.all([checkDatabase(), checkDatabase()])).toEqual([null, null])
    expect(vi.mocked(console.log).mock.calls).toHaveLength(1)
    expect((await db.siteState.findMany()).map(({ name, value }) => ({ name, value }))).toEqual([
      { name: 'secret_check', value: secretCheckValue() },
    ])
  })

  it('two first starts at once with two secrets: only one of them may run', async () => {
    for (let round = 0; round < 10; round++) {
      await ownerDb.siteState.deleteMany()
      const answers = await Promise.all(['a', 'b', 'a', 'b'].map((value) => saveOrCompareSecret(db, value, new Date())))
      expect(answers.filter((answer) => answer === 'saved')).toHaveLength(1)
      expect(answers.filter((answer) => answer === 'same')).toHaveLength(1)
      expect(answers.filter((answer) => answer === 'other')).toHaveLength(2)
    }
  })
})
