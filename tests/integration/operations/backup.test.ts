import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Decrypter } from 'age-encryption'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSubject } from '@/lib/academics'
import { db } from '@/lib/db'
import { cleanLoginRecords } from '@/lib/operations/cleanup'
import { secretCheckValue } from '@/lib/operations/secret-check'
import { StorageError } from '@/lib/storage'
import * as local from '@/lib/storage/local'
import { execute, ROLES } from '../setup/cluster'
import { runScript } from '../setup/run-script'
import { startS3Server } from '../storage/s3-server'
import {
  backup, backupEnv, cluster, expectNoSecret, filesIn, folder, KNOWN_NAME, newFolder, notes, privateKey, publicKey, query,
  readJson, replaceProgram, SITE,
} from './backup-world'

vi.mock('@/lib/storage/local', { spy: true })

const NOW = new Date('2026-12-27T10:00:00.000Z')
const NAME = '2026-12-27T10-00-00-000Z'
const both = (path: string) => [`${path}.dump.age`, `${path}.json`]
const inAll = (name: string) => ['daily', 'hourly', 'monthly'].flatMap((dir) => both(`${dir}/${name}`))
const addAttempts = (count: number, phone: string) => execute(cluster.url('owner', SITE), `
  INSERT INTO login_attempts (id, phone_number, id_number_hmac, successful)
  SELECT gen_random_uuid(), '${phone}', md5(random()::text) || md5(random()::text), false FROM generate_series(1, ${count})`)

/** What is inside a backup, as SQL. With the private key, as the operator would do it */
async function open(root: string, name: string): Promise<string> {
  const decrypter = new Decrypter()
  decrypter.addIdentity(privateKey)
  const plain = await decrypter.decrypt(new Uint8Array(readFileSync(join(root, name))))
  return execFileSync('pg_restore', ['-f', '-'], { input: plain, maxBuffer: 1e9 }).toString()
}

let undo: (() => void) | undefined
beforeAll(async () => {
  await db.user.create({ data: { fullName: KNOWN_NAME, phoneNumber: '0590000001', idNumberHmac: 'a'.repeat(64), idNumberLast4: '0001', role: 'ADMIN' } })
  await addAttempts(3_000, 'before')
  await db.siteState.create({ data: { name: 'secret_check', value: secretCheckValue(), updatedAt: new Date() } })
})
beforeEach(() => execute(cluster.url('boss', SITE), 'DELETE FROM backup_notes'))
afterEach(() => {
  undo?.()
  undo = undefined
  vi.mocked(local.createLocalStorage).mockReset()
})
afterAll(() => db.$disconnect())

describe('npm run backup', () => {
  it('saves the whole database encrypted, with the number of rows of each table', async () => {
    const root = newFolder()
    expect((await backup(root, { now: NOW })).problem).toBeNull()
    expect(filesIn(root)).toEqual(inAll(NAME))

    const { savedAt, counts } = readJson(root, `hourly/${NAME}.json`)
    expect(savedAt).toBe(NOW.toISOString())
    const tables = await query<{ name: string }>('boss', `SELECT relname AS name FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1`)
    expect(Object.keys(counts)).toEqual(tables.map(({ name }) => name))
    expect(counts).toMatchObject({ users: 1, login_attempts: 3_000, sessions: 0 })
    // Only names of tables and numbers (6.6)
    expect(Object.values(counts).every((count) => Number.isInteger(count))).toBe(true)

    for (const file of inAll(NAME).filter((name) => name.endsWith('.age'))) {
      const bytes = readFileSync(join(root, file))
      expect(bytes.subarray(0, 21).toString()).toBe('age-encryption.org/v1')
      for (const text of [KNOWN_NAME, '0590000001', 'login_attempts', 'PGDMP']) expect(bytes.includes(text)).toBe(false)
    }
    const content = await open(root, `daily/${NAME}.dump.age`)
    expect(content).toContain(KNOWN_NAME)
    // The check value is in it, but no secret (6.7)
    expect(content).toContain(secretCheckValue())
    const passwords = Object.keys(ROLES).map((role) => new URL(cluster.url(role as keyof typeof ROLES, 'x')).password)
    for (const secret of [process.env.HMAC_SECRET!, privateKey, ...passwords]) expect(content.includes(secret)).toBe(false)
    expect(await notes()).toEqual({ database: NOW.toISOString(), 'daily:2026-12-27': NOW.toISOString(), 'monthly:2026-12': NOW.toISOString() })
  })

  it('writes to daily and monthly only the first time in a day and a month', async () => {
    const root = newFolder()
    const times = ['2025-12-30T23:59:59.999Z', '2025-12-31T00:00:00.000Z', '2025-12-31T23:00:00.000Z', '2026-01-01T00:00:00.000Z']
    for (const time of times) expect((await backup(root, { now: new Date(time) })).problem).toBeNull()
    const names = times.map((time) => time.replace(/[:.]/g, '-'))
    const dumps = filesIn(root).filter((file) => file.endsWith('.age')).map((file) => file.replace('.dump.age', ''))
    expect(dumps).toEqual([
      ...[names[0], names[1], names[3]].map((name) => `daily/${name}`),
      ...names.map((name) => `hourly/${name}`),
      ...[names[0], names[3]].map((name) => `monthly/${name}`),
    ])
    expect((await notes()).database).toBe(times[3])
    // An earlier one that ends late does not take the time back
    await backup(root, { now: new Date(times[2]) })
    expect((await notes()).database).toBe(times[3])
  })

  it('replaces the time of a computer whose clock was ahead, so that the alarm notices missing backups again', async () => {
    const root = newFolder()
    expect((await backup(root, { now: new Date(Date.now() + 3_600_000) })).problem).toBeNull()
    const now = new Date()
    expect((await backup(root, { now })).problem).toBeNull()
    expect((await notes()).database).toBe(now.toISOString())
  })

  it('cannot be stopped by the app role with a large object, which the site never uses', async () => {
    await execute(cluster.url('app', SITE), "SELECT lo_from_bytea(4242, 'x')")
    try {
      expect((await backup(newFolder(), { now: NOW })).problem).toBeNull()
    } finally {
      await execute(cluster.url('app', SITE), 'SELECT lo_unlink(4242)')
    }
  })

  it('has one state of the database: rows added during the dump are in neither the file nor the counts', async () => {
    const root = newFolder()
    const flag = join(folder, 'dump-started')
    undo = replaceProgram('pg_dump', `touch "${flag}"; sleep 1; exec "$REAL" "$@"`)
    const running = backup(root, { now: NOW })
    await vi.waitFor(() => readFileSync(flag), { timeout: 20_000 })
    await addAttempts(7, 'during')
    expect((await running).problem).toBeNull()
    expect(readJson(root, `hourly/${NAME}.json`).counts.login_attempts).toBe(3_000)
    expect(await query('boss', `SELECT 1 FROM login_attempts WHERE phone_number = 'during'`)).toHaveLength(7)
    expect(await open(root, `hourly/${NAME}.dump.age`)).not.toContain('during')
    await execute(cluster.url('boss', SITE), `DELETE FROM login_attempts WHERE phone_number = 'during'`)
  })

  it('lets the site work: a change and the cleanup end while the dump still runs, and the dump has the state before them', async () => {
    const root = newFolder()
    const [flag, end] = [join(folder, 'dump-holds'), join(folder, 'dump-may-end')]
    await addAttempts(1, 'cleaned')
    await execute(cluster.url('owner', SITE), `UPDATE login_attempts SET attempted_at = now() - interval '31 days' WHERE phone_number = 'cleaned'`)
    const { id } = await db.user.findFirstOrThrow({ where: { role: 'ADMIN' } })
    undo = replaceProgram('pg_dump', `touch "${flag}"; while [ ! -f "${end}" ]; do sleep 0.1; done; exec "$REAL" "$@"`)
    let isRunning = true
    const running = backup(root, { now: NOW }).finally(() => { isRunning = false })
    try {
      await vi.waitFor(() => readFileSync(flag), { timeout: 20_000 })
      // The backup has read every table by now, and keeps its locks until the dump has ended
      const ctx = { actor: { id, role: 'ADMIN' as const }, ipAddress: null, clock: () => new Date() }
      expect(await createSubject(ctx, { name: 'مادة أثناء النسخ' })).toMatchObject({ success: true })
      await cleanLoginRecords(new Date())
      expect(await query('boss', `SELECT 1 FROM login_attempts WHERE phone_number = 'cleaned'`)).toEqual([])
      expect(isRunning).toBe(true)
    } finally {
      writeFileSync(end, '')
    }
    expect((await running).problem).toBeNull()
    expect(readJson(root, `hourly/${NAME}.json`).counts).toMatchObject({ login_attempts: 3_001, subjects: 0 })
    const content = await open(root, `hourly/${NAME}.dump.age`)
    expect([content.includes('cleaned'), content.includes('مادة أثناء النسخ')]).toEqual([true, false])
  })

  it.each([
    ['stops in the middle', '"$REAL" "$@" | head -c 200000; exit 3', 'pg_dump ended with code 3'],
    ['is killed', '"$REAL" "$@" | head -c 200000; kill -9 $$', 'pg_dump ended with SIGKILL'],
    ['is too old', 'echo "pg_dump: error: aborting because of server version mismatch" >&2; exit 1', 'pg_dump is older than the database'],
    ['fails with a message that has an address', 'echo "connection to server at \\"127.0.0.1\\", user \\"alakademia_backup\\" failed" >&2; exit 1', 'pg_dump ended with code 1'],
  ])('leaves no file and no time when pg_dump %s', async (_, script, reason) => {
    const root = newFolder()
    undo = replaceProgram('pg_dump', script)
    const { problem } = await backup(root, { now: NOW })
    expect(problem).toContain(`Failed in step "2. Database": ${reason}`)
    expect(filesIn(root)).toEqual([])
    expect(await notes()).toEqual({})
  })

  it('says when pg_dump is missing', async () => {
    const root = newFolder()
    const path = process.env.PATH
    undo = () => void (process.env.PATH = path)
    process.env.PATH = '/nowhere'
    expect((await backup(root)).problem).toContain('pg_dump was not found')
    expect(filesIn(root)).toEqual([])
  })

  it('names a table that the backup role may not read', async () => {
    await execute(cluster.url('owner', SITE), 'CREATE TABLE undecided (id int)')
    try {
      expect((await backup(newFolder())).problem).toMatch(/42501|no right for the table undecided/)
    } finally {
      await execute(cluster.url('owner', SITE), 'DROP TABLE undecided')
    }
  })

  it('does not wait forever together with a migration that waits for a table', async () => {
    // The migration waits for the lock of the counting, and pg_dump waits for the migration
    const flag = join(folder, 'waiting')
    undo = replaceProgram('pg_dump', `touch "${flag}"; sleep 1; for a in "$@"; do case "$a" in --lock-wait*) ;; *) set -- "$@" "$a";; esac; shift; done; exec "$REAL" "$@" --lock-wait-timeout=1s`)
    const running = backup(newFolder())
    await vi.waitFor(() => readFileSync(flag), { timeout: 20_000 })
    const migration = execute(cluster.url('owner', SITE), 'ALTER TABLE subjects ADD COLUMN for_test int')
    expect((await running).problem).toContain('pg_dump waited too long for a table. Is a migration running?')
    await migration
    await execute(cluster.url('owner', SITE), 'ALTER TABLE subjects DROP COLUMN for_test')
  })

  describe('leaves no backup when the storage fails', () => {
    it.each([
      ['at the start', 'startUpload', 1],
      ['in the middle', 'putPart', 2],
      ['at the counts', 'put', 1],
      ['at the end', 'finishUpload', 1],
    ] as const)('%s', async (_, method, call) => {
      const root = newFolder()
      const { createLocalStorage } = await vi.importActual<typeof local>('@/lib/storage/local')
      vi.mocked(local.createLocalStorage).mockImplementation((dir) => {
        const storage = createLocalStorage(dir)
        const real = storage[method] as (...args: unknown[]) => Promise<never>
        let calls = 0
        return { ...storage, [method]: (...args: unknown[]) => ((calls += 1) === call ? Promise.reject(new StorageError('DOWN')) : real(...args)) }
      })
      expect((await backup(root, { now: NOW })).problem).toBe('Failed in step "2. Database": DOWN')
      expect(filesIn(root).filter((file) => !file.endsWith('.json'))).toEqual([])
      expect(await notes()).toEqual({})
    })
  })

  it('refuses wrong settings before any work', async () => {
    const root = newFolder()
    const link = newFolder()
    mkdirSync(join(root, 'books'), { recursive: true })
    symlinkSync(root, link)
    const s3 = {
      BACKUP_DRIVER: 's3', BACKUP_S3_ENDPOINT: 'https://s3.example.com/', BACKUP_S3_REGION: 'x', BACKUP_S3_BUCKET: 'same',
      BACKUP_S3_ACCESS_KEY_ID: 'a', BACKUP_S3_SECRET_ACCESS_KEY: 'b',
    }
    const refused: [Record<string, string | undefined>, string][] = [
      [{ BACKUP_DATABASE_URL: '' }, 'BACKUP_DATABASE_URL is missing'],
      [{ BACKUP_DATABASE_URL: cluster.url('backup', SITE).replace(/:[0-9a-f]+@/, ':wrong@') }, 'BACKUP_DATABASE_URL does not work: 28P01'],
      [{ BACKUP_PUBLIC_KEY: undefined }, 'BACKUP_PUBLIC_KEY is missing'],
      [{ BACKUP_PUBLIC_KEY: privateKey }, 'BACKUP_PUBLIC_KEY has the private key'],
      [{ BACKUP_PUBLIC_KEY: publicKey.slice(0, -3) }, 'BACKUP_PUBLIC_KEY must be the public key'],
      [{ BACKUP_DRIVER: undefined }, 'BACKUP_DRIVER is missing. It must be local or s3'],
      [{ BACKUP_LOCAL_DIR: undefined }, 'BACKUP_LOCAL_DIR is missing'],
      [{ BACKUP_LOCAL_DIR: 'backups' }, 'BACKUP_LOCAL_DIR must be a full path'],
      [{ BACKUP_DRIVER: 's3' }, 'BACKUP_S3_ENDPOINT is missing; BACKUP_S3_REGION is missing'],
      [{ STORAGE_LOCAL_DIR: root }, 'another storage than the books'],
      [{ STORAGE_LOCAL_DIR: join(root, 'books') }, 'another storage than the books'],
      [{ STORAGE_LOCAL_DIR: join(link, 'new') }, 'another storage than the books'],
      [{
        ...s3, STORAGE_DRIVER: 's3', S3_ENDPOINT: 'https://S3.example.com', S3_REGION: 'y', S3_BUCKET: 'same',
        S3_ACCESS_KEY_ID: 'c', S3_SECRET_ACCESS_KEY: 'd',
      }, 'another storage than the books'],
      [{ BACKUP_DATABASE_URL: `${cluster.url('backup', SITE)}?sslmode=no-verify` }, 'only sslmode=verify-full'],
    ]
    for (const [changes, reason] of refused) expect((await backup(root, { changes })).problem).toContain(reason)
    expect(filesIn(root)).toEqual([])
    expect(await notes()).toEqual({})
  })

  it('works with an S3 storage and a key that can only add files', async () => {
    const server = await startS3Server()
    try {
      for (const method of ['GET', 'HEAD', 'DELETE']) server.cause({ method, kind: 'fail', status: 403, code: 'AccessDenied' })
      const { endpoint, region, bucket, accessKeyId, secretAccessKey } = server.config
      const env = backupEnv('', {
        BACKUP_DRIVER: 's3', BACKUP_LOCAL_DIR: '', BACKUP_S3_ENDPOINT: endpoint, BACKUP_S3_REGION: region, BACKUP_S3_BUCKET: bucket,
        BACKUP_S3_ACCESS_KEY_ID: accessKeyId, BACKUP_S3_SECRET_ACCESS_KEY: secretAccessKey,
      })
      const good = await runScript('backup', { env })
      expect(good).toMatchObject({ status: 0, stderr: '' })
      expectNoSecret(good.stdout)
      expect([...server.files.keys()].map((key) => key.replace(/\/.*Z/, '')).sort())
        .toEqual(['daily.dump.age', 'daily.json', 'hourly.dump.age', 'hourly.json', 'monthly.dump.age', 'monthly.json'])
      const before = await notes()

      // The connection breaks off at a part, three times
      server.files.clear()
      server.cause({ method: 'PUT', match: 'partNumber', kind: 'lose' })
      const failed = await runScript('backup', { env })
      expect(failed.status).toBe(1)
      expect(failed.stderr).toMatch(/^Failed in step "2\. Database": PUT_\w+\n$/)
      expectNoSecret(failed.stdout + failed.stderr)
      expect([...server.files.keys()]).toEqual([])
      expect(await notes()).toEqual(before)
    } finally {
      await server.stop()
    }
  })

  it('has no address or password in the list of processes, and gives pg_dump no other secret', async () => {
    const seen = newFolder()
    mkdirSync(seen)
    undo = replaceProgram('pg_dump', `ps -ww -o args= -p $$,$PPID > "${seen}/processes"; env > "${seen}/env"; exec "$REAL" "$@"`)
    const result = await runScript('backup', { env: backupEnv(newFolder(), { PATH: process.env.PATH, BACKUP_S3_SECRET_ACCESS_KEY: 'another-secret' }) })
    expect(result.status).toBe(0)
    const processes = readFileSync(join(seen, 'processes'), 'utf8')
    expect(processes).toMatch(/backup\.ts[^]*--snapshot=|--snapshot=[^]*backup\.ts/)
    for (const role of Object.keys(ROLES) as (keyof typeof ROLES)[]) expect(processes).not.toContain(new URL(cluster.url(role, 'x')).password)
    expect(processes).not.toContain('postgresql://')
    const names = readFileSync(join(seen, 'env'), 'utf8').split('\n').map((line) => line.split('=')[0])
    expect(names.filter((name) => /SECRET|KEY|URL/.test(name))).toEqual([])
  })
})
