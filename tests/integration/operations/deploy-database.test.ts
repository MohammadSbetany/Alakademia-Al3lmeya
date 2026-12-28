import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { BACKUP_TOO_STRONG, deployDatabase } from '@/lib/operations/deploy-database'
import { PROBLEMS } from '@/lib/operations/start-checks'
import { execute, ROLES, startCluster, withClient, type Cluster, type RoleName } from '../setup/cluster'
import { runScript } from '../setup/run-script'

const root = join(import.meta.dirname, '../../..')
const NEW = '20261227180000_database_rights'
const BROKEN = '20991231000000_broken'

let cluster: Cluster
let other: Cluster
/** A copy of the project, for other migrations */
const folder = mkdtempSync(join(tmpdir(), 'alakademia-deploy-'))
let count = 0
let database: string

beforeAll(async () => {
  ;[cluster, other] = await Promise.all([startCluster(), startCluster()])
  mkdirSync(join(folder, 'prisma'))
  for (const file of ['prisma/schema.prisma', 'prisma.config.ts']) cpSync(join(root, file), join(folder, file))
  writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'))
})
afterAll(async () => {
  rmSync(folder, { recursive: true })
  await Promise.all([cluster?.stop(), other?.stop()])
})
beforeEach(async () => {
  database = `site_${(count += 1)}`
  await execute(cluster.url('owner', 'postgres'), `CREATE DATABASE ${database}`)
  await execute(cluster.url('boss', 'postgres'), `ALTER ROLE ${ROLES.app} RESET ALL`)
})

/** The copy gets the migrations that `choose` wants, and a broken one with this SQL */
function useMigrations(choose: (name: string) => boolean, broken?: string) {
  const target = join(folder, 'prisma/migrations')
  rmSync(target, { recursive: true, force: true })
  for (const name of readdirSync(join(root, 'prisma/migrations')).filter((name) => choose(name) || name === 'migration_lock.toml')) {
    cpSync(join(root, 'prisma/migrations', name), join(target, name), { recursive: true })
  }
  if (broken) {
    mkdirSync(join(target, BROKEN))
    writeFileSync(join(target, BROKEN, 'migration.sql'), broken)
  }
}

const addresses = (changes: Record<string, string | undefined> = {}) => ({
  OWNER_DATABASE_URL: cluster.url('owner', database),
  DATABASE_URL: cluster.url('app', database),
  BACKUP_DATABASE_URL: cluster.url('backup', database),
  ...changes,
})
/** Runs the command in this process, and returns the reason of the failure and every line */
async function deploy(changes: Record<string, string | undefined> = {}, project = root) {
  const lines: string[] = []
  const problem = await deployDatabase({ PATH: process.env.PATH, ...addresses(changes) }, { say: (line) => lines.push(line), project })
  expectNoAddress([...lines, problem].join('\n'))
  return { problem, lines }
}
function expectNoAddress(output: string) {
  expect(output).not.toMatch(/postgres(ql)?:\/\/(?!role:password@host)|127\.0\.0\.1|alakademia_/)
  for (const server of [cluster, other]) {
    for (const role of Object.keys(ROLES) as RoleName[]) {
      const { password, port } = new URL(server.url(role, 'x'))
      expect(output).not.toContain(password)
      expect(output).not.toContain(port)
    }
  }
}

const query = <T>(role: RoleName, sql: string) => withClient(cluster.url(role, database), (client) => client.$queryRawUnsafe<T[]>(sql))
const tables = async () => (await query('boss', `SELECT 1 FROM pg_tables WHERE schemaname = 'public'`)).length
const rights = async () => (await query<{ line: string }>('boss', `
  SELECT concat(relname, relacl) AS line FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY relname`)).map(({ line }) => line)
const settings = () => query('app', `
  SELECT current_setting('TimeZone') AS zone, current_setting('lock_timeout') AS lock, current_setting('idle_in_transaction_session_timeout') AS idle,
    current_setting('statement_timeout') AS statement, current_setting('jit') AS jit`)

describe('npm run db:deploy', () => {
  it('prepares an empty database, and does nothing new the second time', async () => {
    expect(await settings()).toEqual([{ zone: 'Asia/Hebron', lock: '0', idle: '0', statement: '0', jit: 'on' }])
    const first = await deploy()
    expect(first.problem).toBeNull()
    expect(first.lines.join('\n')).toContain(NEW)
    expect(first.lines.at(-1)).toBe('The database is ready.')

    await query('app', 'SELECT count(*) FROM users')
    await expect(query('app', 'DELETE FROM audit_logs')).rejects.toThrow('permission denied')
    await query('backup', 'SELECT count(*) FROM users')
    // Of a connection that sends no settings, as behind a pooler that drops them (3.8)
    expect(await settings()).toEqual([{ zone: 'UTC', lock: '5s', idle: '15s', statement: '30s', jit: 'off' }])

    const before = await rights()
    const second = await deploy()
    expect(second.problem).toBeNull()
    expect(second.lines).toContain('   nothing new')
    expect(await rights()).toEqual(before)
  })

  it('brings an older database with data up to date, and gives the new tables their rights', async () => {
    useMigrations((name) => name < NEW)
    // Before the rights were a function, so only the migrations work
    expect((await deploy({}, folder)).problem).toBe('Failed in step "3. Rights of the app and the backup": 42883')
    await query('owner', `INSERT INTO login_attempts (id, phone_number, id_number_hmac) SELECT gen_random_uuid(), '0590000000', i::text FROM generate_series(1, 1000) i`)
    await query('owner', `INSERT INTO audit_logs (id, action, details) VALUES (gen_random_uuid(), 'test', '{}')`)

    const newer = readdirSync(join(root, 'prisma/migrations')).filter((name) => name >= NEW && name !== 'migration_lock.toml').sort()
    const { problem, lines } = await deploy()
    expect(problem).toBeNull()
    expect(lines.filter((line) => line.startsWith('   '))).toEqual([newer.map((name) => `   ${name}`).join('\n')])
    expect(await query('app', 'SELECT (SELECT count(*)::int FROM login_attempts) AS attempts, (SELECT count(*)::int FROM audit_logs) AS entries'))
      .toEqual([{ attempts: 1000, entries: 1 }])
    await query('app', `INSERT INTO site_state VALUES ('cleanup', 'x', now())`)
  })

  it('names a migration that fails, and leaves the rights as they were', async () => {
    expect((await deploy()).problem).toBeNull()
    const before = await rights()
    // The message of PostgreSQL has the phone number
    useMigrations(() => true, `CREATE TABLE half (id int); SELECT '0599123456'::uuid;`)
    const { problem, lines } = await deploy({}, folder)
    expect(problem).toBe(`Failed in step "2. Migrations": P3018, ${BROKEN}, 22P02. The rights were not changed, but a part of this migration can be saved`)
    expect(lines).toEqual(['1. Addresses and roles ...', '2. Migrations ...'])
    // Prisma 7 saves each statement for itself. The new table has no rights yet
    const after = await rights()
    expect(after).toContain('half')
    expect(after.filter((line) => line !== 'half')).toEqual(before)
    // And again, now because the failed one is still in the list
    expect((await deploy({}, folder)).problem).toContain(`Failed in step "2. Migrations": P3009, ${BROKEN}`)
  })

  it('undoes a migration with BEGIN and COMMIT completely, and runs it again after it was corrected', async () => {
    const sql = (value: string) => `BEGIN; CREATE TABLE whole (id uuid); INSERT INTO whole VALUES ('${value}'); COMMIT;`
    useMigrations(() => true, sql('x'))
    // The error in the transaction hides the first one, so there is no code. The log of PostgreSQL has it
    expect((await deploy({}, folder)).problem).toContain(`Failed in step "2. Migrations": ${BROKEN}.`)
    expect(await query('boss', `SELECT 1 FROM pg_tables WHERE tablename = 'whole'`)).toEqual([])

    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'resolve', '--rolled-back', BROKEN], {
      cwd: folder, env: { ...process.env, DATABASE_URL: cluster.url('owner', database), CHECKPOINT_DISABLE: '1' }, stdio: 'pipe',
    })
    useMigrations(() => true, sql('00000000-0000-4000-8000-000000000001'))
    expect((await deploy({}, folder)).problem).toBeNull()
    expect(await query('app', 'SELECT count(*)::int AS n FROM whole')).toEqual([{ n: 1 }])
  })

  it('leaves the old rights when the new ones cannot be set completely', async () => {
    expect((await deploy()).problem).toBeNull()
    // A table of somebody else: the owner of the others cannot give rights to it
    await execute(cluster.url('boss', database), 'CREATE TABLE foreign_things (id int)')
    const before = await rights()
    expect((await deploy()).problem).toBe('Failed in step "3. Rights of the app and the backup": 42501')
    expect(await rights()).toEqual(before)
  })

  it('refuses before any change', async () => {
    const wrongPassword = cluster.url('app', database).replace(/:[0-9a-f]+@/, ':wrong@')
    const refused: [Record<string, string | undefined>, string][] = [
      [{ OWNER_DATABASE_URL: undefined }, 'OWNER_DATABASE_URL is missing'],
      [{ BACKUP_DATABASE_URL: '' }, 'BACKUP_DATABASE_URL is missing'],
      [{ DATABASE_URL: 'localhost' }, 'DATABASE_URL must be postgresql://role:password@host:port/database'],
      [{ BACKUP_DATABASE_URL: `postgresql://127.0.0.1/${database}` }, 'BACKUP_DATABASE_URL must be postgresql://role:password@host:port/database'],
      [{ DATABASE_URL: cluster.url('owner', database) }, 'three different roles'],
      [{ BACKUP_DATABASE_URL: cluster.url('owner', database) }, 'three different roles'],
      [{ BACKUP_DATABASE_URL: cluster.url('app', database) }, 'three different roles'],
      [{ DATABASE_URL: cluster.url('app', 'postgres') }, 'the same database'],
      [{ BACKUP_DATABASE_URL: cluster.url('backup', 'postgres') }, 'the same database'],
      [{ BACKUP_DATABASE_URL: cluster.url('backup', database).replace(ROLES.backup, 'nobody') }, 'the role of BACKUP_DATABASE_URL does not exist'],
      [{ DATABASE_URL: wrongPassword }, 'DATABASE_URL does not work: 28P01'],
      [{ OWNER_DATABASE_URL: `postgresql://${ROLES.owner}:x@127.0.0.1:1/${database}` }, 'OWNER_DATABASE_URL does not work: DatabaseNotReachable'],
    ]
    for (const [changes, reason] of refused) {
      const { problem } = await deploy(changes)
      expect(problem).toContain('Failed in step "1. Addresses and roles": ')
      expect(problem).toContain(reason)
    }
    expect(await tables()).toBe(0)
  })

  it('names a server that never answers, for example behind a firewall: it has no code', async () => {
    // It takes the connection and says nothing
    const sockets: Socket[] = []
    const silent = createServer((socket) => sockets.push(socket)).listen(0, '127.0.0.1')
    await new Promise((resolve) => silent.once('listening', resolve))
    try {
      const url = `postgresql://${ROLES.owner}:x@localhost:${(silent.address() as AddressInfo).port}/${database}`
      // Before, the reason was only "Error"
      expect((await deploy({ OWNER_DATABASE_URL: url })).problem)
        .toBe('Failed in step "1. Addresses and roles": OWNER_DATABASE_URL does not work: NoAnswerInTime')
    } finally {
      silent.close()
      for (const socket of sockets) socket.destroy()
    }
  }, 30_000)

  it('refuses a database with the same name on another server', async () => {
    await execute(other.url('owner', 'postgres'), `CREATE DATABASE ${database}`)
    expect((await deploy({ DATABASE_URL: other.url('app', database) })).problem).toContain('two different servers')
    expect(await tables()).toBe(0)
  })

  it('names what is still wrong with the app role at the end', async () => {
    expect((await deploy()).problem).toBeNull()
    await execute(cluster.url('boss', 'postgres'), `ALTER ROLE ${ROLES.app} IN DATABASE ${database} SET TimeZone = 'Asia/Hebron'`)
    await execute(cluster.url('boss', 'postgres'), `ALTER ROLE ${ROLES.app} IN DATABASE ${database} SET lock_timeout = 0`)
    expect((await deploy()).problem).toBe('Failed in step "5. Check as the app role": '
      + 'another time zone than UTC is saved for the app role in this database; a time limit of the app role is 0 in this database')

    await execute(cluster.url('boss', 'postgres'), `GRANT ${ROLES.owner} TO ${ROLES.app}`)
    try {
      expect((await deploy()).problem).toContain(`${PROBLEMS.ownsTables}; ${PROBLEMS.auditLog}`)
    } finally {
      await execute(cluster.url('boss', 'postgres'), `REVOKE ${ROLES.owner} FROM ${ROLES.app}`)
    }
  })

  // The owner of a database also owns its schema `public`, and can drop every table and trigger in it. Many hosts make a
  // database together with its first role
  it.each([
    ['owns the database', () => `ALTER DATABASE ${database} OWNER TO ${ROLES.app}`, () => `ALTER DATABASE ${database} OWNER TO ${ROLES.owner}`],
    ['owns the schema', () => `ALTER SCHEMA public OWNER TO ${ROLES.app}`, () => 'ALTER SCHEMA public OWNER TO pg_database_owner'],
    ['owns the function of a trigger', () => `ALTER FUNCTION prevent_audit_modifications() OWNER TO ${ROLES.app}`,
      () => `ALTER FUNCTION prevent_audit_modifications() OWNER TO ${ROLES.owner}`],
  ])('refuses an app role that %s, because it could remove the audit log', async (_name, give, takeBack) => {
    expect((await deploy()).problem).toBeNull()
    await execute(cluster.url('boss', database), give())
    try {
      expect((await deploy()).problem).toBe(`Failed in step "5. Check as the app role": ${PROBLEMS.ownsTables}`)
      // The danger is real
      await expect(execute(cluster.url('app', database), 'DROP FUNCTION prevent_audit_modifications() CASCADE')).resolves.toBeDefined()
    } finally {
      await execute(cluster.url('boss', database), takeBack()).catch(() => {}) // The function is gone
    }
  })

  it.each(['CREATEROLE', 'REPLICATION', 'pg_execute_server_program', 'pg_write_server_files', 'pg_read_server_files'])(
    'refuses an app role and a backup role with %s', async (power) => {
      const change = (role: string, on: boolean) => execute(cluster.url('boss', 'postgres'), power.startsWith('pg_')
        ? `${on ? 'GRANT' : 'REVOKE'} ${power} ${on ? 'TO' : 'FROM'} ${role}`
        : `ALTER ROLE ${role} ${on ? '' : 'NO'}${power}`)
      expect((await deploy()).problem).toBeNull()
      for (const [role, problem] of [
        [ROLES.app, `"5. Check as the app role": ${PROBLEMS.superuser}`], [ROLES.backup, `"6. Check of the backup role": ${BACKUP_TOO_STRONG}`],
      ]) {
        await change(role, true)
        try {
          expect((await deploy()).problem).toBe(`Failed in step ${problem}`)
        } finally {
          await change(role, false)
        }
      }
    })

  it('refuses a backup role that belongs to the owner or the app', async () => {
    for (const other of [ROLES.owner, ROLES.app]) {
      await execute(cluster.url('boss', 'postgres'), `GRANT ${other} TO ${ROLES.backup}`)
      try {
        expect((await deploy()).problem).toBe(`Failed in step "6. Check of the backup role": ${BACKUP_TOO_STRONG}`)
      } finally {
        await execute(cluster.url('boss', 'postgres'), `REVOKE ${other} FROM ${ROLES.backup}`)
      }
    }
  })

  it('works as a command, with exit code 1 for a failure and no address in the output', async () => {
    const failed = await runScript('db:deploy', { env: addresses({ OWNER_DATABASE_URL: undefined }) })
    expect(failed).toMatchObject({ status: 1, stderr: 'Failed in step "1. Addresses and roles": OWNER_DATABASE_URL is missing\n' })
    const good = await runScript('db:deploy', { env: addresses() })
    expect(good).toMatchObject({ status: 0, stderr: '' })
    expect(good.stdout).toMatch(/The database is ready\.\n$/)
    for (const { stdout, stderr } of [failed, good]) expectNoAddress(stdout + stderr)
  })
})
