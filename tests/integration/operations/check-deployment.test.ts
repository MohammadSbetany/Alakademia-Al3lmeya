import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateX25519Identity, identityToRecipient } from 'age-encryption'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PrismaClient } from '@/generated/prisma/client'
import { memoryFinding, readSiteAddress } from '@/lib/operations/check-deployment'
import { deployDatabase } from '@/lib/operations/deploy-database'
import { secretCheckValue } from '@/lib/operations/secret-check'
import { computeIdNumberHmac } from '@/lib/security'
import { checkAddOnlyStorage, StorageError, type BookStorage } from '@/lib/storage'
import { startBuiltServer } from '../setup/built-server'
import { execute, ROLES, startCluster, withClient, type Cluster, type RoleName } from '../setup/cluster'
import { startHostProxy, VISITOR, type Mistakes } from '../setup/host-proxy'
import { findSecrets } from '../setup/no-secrets'
import { removeUsers } from '../setup/people'
import { runScript } from '../setup/run-script'
import { startS3Server } from '../storage/s3-server'

const DATABASE = 'site'
/** Wrong until `npm run backup` is part of this version. Then this list is empty, and the test needs its settings */
const NOT_BUILT: string[] = []

let cluster: Cluster
let server: Awaited<ReturnType<typeof startBuiltServer>>
let proxy: Awaited<ReturnType<typeof startHostProxy>>
const publicKey = await identityToRecipient(await generateX25519Identity())
const backups = mkdtempSync(join(tmpdir(), 'alakademia-check-backups-'))
const books = mkdtempSync(join(tmpdir(), 'alakademia-check-'))

const asOwner = <T>(work: (client: PrismaClient) => Promise<T>) => withClient(cluster.url('owner', DATABASE), work)
// The clock of PostgreSQL: this connection does not use UTC, so it would save another time than the one of a Date
const noteBackup = (hoursAgo: number) => asOwner((db) => db.$executeRaw`
  INSERT INTO backup_notes (name, bytes, saved_at) VALUES ('database', 1, now() - ${hoursAgo}::float8 * interval '1 hour')
  ON CONFLICT (name) DO UPDATE SET saved_at = EXCLUDED.saved_at`)

beforeAll(async () => {
  cluster = await startCluster()
  await execute(cluster.url('owner', 'postgres'), `CREATE DATABASE ${DATABASE}`)
  const problem = await deployDatabase({
    PATH: process.env.PATH, OWNER_DATABASE_URL: cluster.url('owner', DATABASE), DATABASE_URL: cluster.url('app', DATABASE),
    BACKUP_DATABASE_URL: cluster.url('backup', DATABASE),
  }, { say: () => {} })
  expect(problem).toBeNull()
  server = await startBuiltServer({ DATABASE_URL: cluster.url('app', DATABASE), STORAGE_LOCAL_DIR: books })
  proxy = await startHostProxy(server.url)
})
afterAll(async () => {
  await proxy?.stop()
  await server?.stop()
  await cluster?.stop()
  rmSync(backups, { recursive: true, force: true })
  rmSync(books, { recursive: true, force: true })
})
beforeEach(async () => {
  proxy.mistakes = {}
  await noteBackup(1)
  const value = secretCheckValue()
  await asOwner((db) => db.siteState.upsert({
    where: { name: 'secret_check' }, create: { name: 'secret_check', value, updatedAt: new Date() }, update: { value },
  }))
})

/** Runs the command and returns the text of every point that is wrong */
async function check(mistakes: Mistakes = {}, env: Record<string, string> = {}, role: RoleName = 'app', cwd?: string) {
  proxy.mistakes = mistakes
  const { status, stdout, stderr } = await runScript('check:deployment', {
    args: [proxy.url],
    cwd,
    env: {
      DATABASE_URL: cluster.url(role, DATABASE), NODE_ENV: 'production', TRUSTED_IP_HEADER: 'x-real-ip',
      STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: books, NODE_EXTRA_CA_CERTS: proxy.certificate,
      BACKUP_DATABASE_URL: cluster.url('backup', DATABASE), BACKUP_PUBLIC_KEY: publicKey, BACKUP_DRIVER: 'local', BACKUP_LOCAL_DIR: backups, ...env,
    },
  })
  const output = stdout + stderr
  expect(findSecrets(output)).toEqual([])
  expect(output).not.toMatch(/postgres(ql)?:\/\/|05\d{8}|alakademia_/)
  expect(output).not.toContain(books)
  for (const name of Object.keys(ROLES) as RoleName[]) expect(output).not.toContain(new URL(cluster.url(name, 'x')).password)

  const lines = stdout.split('\n').flatMap((line) => {
    const [, state, point, text] = /^(ok   |WRONG) ([^:]+): (.*)$/.exec(line) ?? []
    return state ? [{ isGood: state !== 'WRONG', point, text }] : []
  })
  expect(lines).toHaveLength(16)
  const isWrong = lines.filter(({ isGood }) => !isGood)
  expect(status).toBe(isWrong.length > 0 ? 1 : 0)
  return {
    wrong: Object.fromEntries(isWrong.filter(({ point }) => !NOT_BUILT.includes(point)).map(({ point, text }) => [point, text])),
    text: (name: string) => lines.find(({ point }) => point === name)!.text,
  }
}

describe('npm run check:deployment', () => {
  it('finds everything good, and leaves only one failed login with its audit entry', async () => {
    const count = () => asOwner(async (db) => ({
      attempts: await db.loginAttempt.findMany({ select: { ipAddress: true, successful: true } }),
      entries: await db.auditLog.findMany({ select: { action: true, userId: true, ipAddress: true, details: true } }),
      others: [
        await db.session.count(), await db.rateLimitLock.count(), await db.examAttempt.count(), await db.user.count(),
        (await db.siteState.findMany()).length, await db.backupNote.count(),
      ],
    }))
    const before = await count()
    const files = readdirSync(books)
    const { wrong, text } = await check()
    expect(wrong).toEqual({})
    expect(text('Address of the visitor')).toBe('good. Your address starts with 203.0')

    const after = await count()
    expect(after.attempts).toEqual([...before.attempts, { ipAddress: VISITOR, successful: false }])
    expect(after.entries).toEqual([...before.entries, { action: 'login_failed', userId: null, ipAddress: VISITOR, details: {} }])
    expect(after.others).toEqual(before.others)
    expect(readdirSync(books)).toEqual(files)
  })

  it.each<[string, Mistakes, string, string]>([
    ['passes on the address of the visitor', { request: (sent, visitor) => { sent['x-real-ip'] = visitor['x-real-ip'] ?? VISITOR } },
      'Address of the visitor', 'a visitor chooses the address. The proxy must replace x-real-ip'],
    ['adds to the address', { request: (sent, visitor) => { sent['x-real-ip'] = [visitor['x-real-ip'], VISITOR].filter(Boolean).join(', ') } },
      'Address of the visitor', 'no valid address'],
    ['removes the address', { request: (sent) => { delete sent['x-real-ip'] } }, 'Address of the visitor', 'no valid address'],
    ['answers http itself', { http: (_, answer) => answer.end('hello') }, 'http', 'The status was 200'],
    ['sends http to another host', { http: (_, answer) => answer.writeHead(308, { location: 'https://elsewhere.example/login' }).end() }, 'http', 'the same host'],
    ['sends http to http', { http: ({ headers }, answer) => answer.writeHead(308, { location: `http://${headers.host}/login` }).end() }, 'http', 'to https'],
    ['sends http to https only for now', { http: ({ headers }, answer) => answer.writeHead(302, { location: `https://${headers.host}/` }).end() }, 'http', '302'],
    ['removes the security policy', { response: (headers) => { delete headers['content-security-policy'] } }, 'Headers', 'Content-Security-Policy'],
    ['changes three headers', { response: (headers) => {
      headers['strict-transport-security'] = 'max-age=31536000; includeSubDomains'
      headers['referrer-policy'] = 'unsafe-url'
      headers['cache-control'] = 'public, max-age=60'
    } }, 'Headers', 'Missing or changed: Strict-Transport-Security, Referrer-Policy, Cache-Control'],
    ['removes two headers', { response: (headers) => { delete headers['x-content-type-options']; delete headers['permissions-policy'] } },
      'Headers', 'Missing or changed: X-Content-Type-Options, Permissions-Policy'],
    ['keeps pages', { cache: true }, 'Cache', 'a page came from a cache'],
    ['says how old an answer is', { response: (headers) => { headers.age = '0' } }, 'Cache', 'a page came from a cache'],
    ['passes on the host name of the visitor', { request: (sent, visitor) => { sent['x-forwarded-host'] = visitor['x-forwarded-host'] ?? visitor.host } },
      'Origin', 'a visitor chooses the host name'],
  ])('finds a proxy that %s', async (_case, mistakes, point, text) => {
    const { wrong } = await check(mistakes)
    expect(wrong).toEqual({ [point]: expect.stringContaining(text) })
  })

  it('finds a proxy that uses its own host name', async () => {
    const { wrong } = await check({ request: (sent) => { sent.host = 'localhost:3000'; delete sent['x-forwarded-host'] } })
    expect(wrong.Origin).toContain('the site refuses its own pages')
    // Next.js refuses the login form for the same reason
    expect(Object.keys(wrong)).toEqual(['Origin', 'Address of the visitor'])
    expect(wrong['Address of the visitor']).toContain('the login did not arrive')
  })

  it('finds two pages with the same nonce', async () => {
    const { wrong } = await check({ response: (headers) => {
      headers['content-security-policy'] = headers['content-security-policy']?.toString().replace(/nonce-[\w+/=]+/g, 'nonce-abc')
    } })
    expect(Object.keys(wrong)).toEqual(['Headers', 'Cache'])
  })

  it('finds a key for the backups that can also delete them', async () => {
    const s3 = await startS3Server()
    try {
      const { endpoint, region, bucket, accessKeyId, secretAccessKey } = s3.config
      const env = {
        BACKUP_DRIVER: 's3', BACKUP_LOCAL_DIR: '', BACKUP_S3_ENDPOINT: endpoint, BACKUP_S3_REGION: region, BACKUP_S3_BUCKET: bucket,
        BACKUP_S3_ACCESS_KEY_ID: accessKeyId, BACKUP_S3_SECRET_ACCESS_KEY: secretAccessKey,
      }
      const point = 'Storage of the backups'
      expect((await check({}, env)).wrong).toEqual({ [point]: expect.stringContaining('the key can delete files') })
      s3.cause({ method: 'DELETE', kind: 'fail', status: 403, code: 'AccessDenied' })
      expect((await check({}, env)).wrong).toEqual({})
    } finally {
      await s3.stop()
    }
  }, 60_000)

  it('finds the wrong settings of the server', async () => {
    await noteBackup(3.1)
    const idNumberHmac = computeIdNumberHmac('000000004')
    const id = randomUUID()
    await asOwner((db) => db.user.create({ data: { id, fullName: 'طالب', phoneNumber: '0590000004', idNumberHmac, idNumberLast4: '0004', role: 'STUDENT' } }))
    await execute(cluster.url('boss', 'postgres'), `ALTER SYSTEM SET log_error_verbosity = 'default'`)
    await execute(cluster.url('boss', 'postgres'), 'SELECT pg_reload_conf()')
    const file = join(books, 'a-file')
    writeFileSync(file, '')
    try {
      const { wrong } = await check({}, { STORAGE_LOCAL_DIR: file, TRUSTED_IP_HEADER: '' })
      expect(wrong).toEqual({
        'Log of the database': expect.stringContaining('log_error_verbosity = terse'),
        'Storage of the books': expect.stringMatching(/^failed while writing the test file: [A-Z_]+$/),
        'Last backup': expect.stringContaining('it is 3 hours old'),
        'Development accounts': expect.stringContaining('1 accounts of the development seed exist'),
        'Address of the visitor': expect.stringContaining('TRUSTED_IP_HEADER is not set'),
      })
    } finally {
      rmSync(file)
      await asOwner((db) => removeUsers(db, [id]))
      await execute(cluster.url('boss', 'postgres'), 'ALTER SYSTEM RESET log_error_verbosity')
      await execute(cluster.url('boss', 'postgres'), 'SELECT pg_reload_conf()')
    }
  })

  it('finds auto_explain, which writes the values of the statements into the log of the database, also with terse', async () => {
    const boss = cluster.url('boss', 'postgres')
    const asApp = (phone: string) => withClient(cluster.url('app', DATABASE), (db) => db.user.count({ where: { phoneNumber: phone } }))
    const set = async (...settings: string[]) => {
      for (const setting of settings) await execute(boss, `ALTER ROLE ${ROLES.app} ${setting}`)
    }
    const finding = { 'Log of the database': expect.stringContaining('auto_explain.log_min_duration = -1') }
    try {
      await set(`SET session_preload_libraries = 'auto_explain'`, 'SET auto_explain.log_min_duration = 0')
      await asApp('0599000111')
      expect(cluster.log()).toContain(`$1 = '0599000111'`)
      expect((await check()).wrong).toEqual(finding)

      // Without the parameters, the plan still repeats the value
      await set('SET auto_explain.log_parameter_max_length = 0')
      await asApp('0599000222')
      expect(cluster.log()).not.toContain(`$1 = '0599000222'`)
      expect(cluster.log()).toContain('0599000222')
      expect((await check()).wrong).toEqual(finding)

      await set('SET auto_explain.log_min_duration = -1')
      await asApp('0599000333')
      expect(cluster.log()).not.toContain('0599000333')
      expect((await check()).wrong).toEqual({})
    } finally {
      await set('RESET session_preload_libraries', 'RESET auto_explain.log_min_duration', 'RESET auto_explain.log_parameter_max_length')
    }
  })

  it('finds the role that owns the tables, and a database that was never used or has no backup', async () => {
    await asOwner(async (db) => { await db.siteState.deleteMany(); await db.backupNote.deleteMany() })
    const { wrong } = await check({}, {}, 'owner')
    expect(wrong).toEqual({
      'Database role': expect.stringContaining('the app role owns the database or something in it'),
      HMAC_SECRET: expect.stringContaining('Start the site once'),
      'Last backup': expect.stringContaining('there is none'),
    })
    // It only looks: the site saves the check value when it starts
    expect(await asOwner((db) => db.siteState.count())).toBe(0)
  })

  it('finds a server that cannot make the PDF of the answers', async () => {
    // The program and its fonts are not in this folder
    expect((await check({}, {}, 'app', backups)).wrong).toEqual({ 'PDF of the answers': expect.stringContaining('The host must allow native programs') })
  })

  it('finds a new version without npm run db:deploy, and an old version on a newer database', async () => {
    // The command looks at the migrations of its own folder, like the site
    const folder = mkdtempSync(join(tmpdir(), 'alakademia-check-version-'))
    const applied = readdirSync('prisma/migrations').filter((name) => /^\d{14}_/.test(name))
    const withVersion = async (names: string[]) => {
      rmSync(join(folder, 'prisma'), { recursive: true, force: true })
      for (const name of names) mkdirSync(join(folder, 'prisma/migrations', name), { recursive: true })
      const { wrong } = await check({}, {}, 'app', folder)
      // The program of the answers is not in this folder
      expect(wrong['PDF of the answers']).toBeDefined()
      return { ...wrong, 'PDF of the answers': undefined }
    }
    try {
      expect(await withVersion([...applied, '20991231000000_of_the_new_version']))
        .toEqual({ Migrations: 'the database does not have all migrations of this version. Run npm run db:deploy' })
      expect(await withVersion(applied.slice(0, -1)))
        .toEqual({ Migrations: 'the database has a migration that this version of the site does not know. Start the newest version' })
      expect(await withVersion(applied)).toEqual({})
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('finds a backup of a computer with a wrong clock', async () => {
    await noteBackup(-1)
    expect((await check()).wrong).toEqual({ 'Last backup': expect.stringContaining('in the future') })
  })

  it('finds another secret', async () => {
    const { wrong } = await check({}, { HMAC_SECRET: 'another-secret-'.padEnd(40, 'z') })
    expect(wrong).toEqual({ HMAC_SECRET: expect.stringContaining('is not the one of this database') })
  })

  it('goes on when the database, or the certificate, does not work, and gives only a code', async () => {
    const [stopped, untrusted] = await Promise.all([
      check({}, { DATABASE_URL: 'postgresql://someone:the-password@127.0.0.1:1/site' }),
      check({}, { NODE_EXTRA_CA_CERTS: '' }),
    ])
    for (const point of ['Database role', 'Migrations', 'HMAC_SECRET', 'Log of the database', 'Clock changes', 'Last backup', 'Development accounts', 'Address of the visitor']) {
      expect(stopped.wrong[point]).toMatch(/^could not be checked: \w+$/)
    }
    expect(Object.keys(stopped.wrong)).toHaveLength(8)
    for (const point of ['Headers', 'Cache', 'Origin', 'Address of the visitor']) {
      expect(untrusted.wrong[point]).toBe('could not be checked: DEPTH_ZERO_SELF_SIGNED_CERT')
    }
    expect(Object.keys(untrusted.wrong)).toHaveLength(4)
  })

  it('asks for encryption with a checked certificate when the database is on another computer', async () => {
    // With a dot at the end it is this computer too, but the command does not know that
    const url = cluster.url('app', DATABASE).replace('127.0.0.1', 'localhost.')
    const certificate = 'the certificate may not be checked. Add sslmode=verify-full to DATABASE_URL'
    const point = 'Connection to the database'
    expect((await check({}, { DATABASE_URL: url })).wrong)
      .toEqual({ [point]: `the connection to PostgreSQL is not encrypted; ${certificate}` })

    // The driver takes the last one of these, not the first part of the address
    const local = cluster.url('app', DATABASE)
    expect((await check({}, { DATABASE_URL: `${local}?host=localhost.` })).wrong[point]).toContain(certificate)
    expect((await check({}, { DATABASE_URL: `${url}?sslmode=verify-full&sslmode=disable` })).wrong[point]).toContain(certificate)

    const set = (sql: string) => execute(cluster.url('boss', 'postgres'), sql)
    await set(`ALTER SYSTEM SET ssl_cert_file = '${proxy.certificate}'`)
    await set(`ALTER SYSTEM SET ssl_key_file = '${proxy.keyFile}'`)
    await set('ALTER SYSTEM SET ssl = on')
    await set('SELECT pg_reload_conf()')
    try {
      const { wrong, text } = await check({}, { DATABASE_URL: `${url}?sslmode=verify-full` })
      expect(wrong).toEqual({})
      expect(text(point)).toContain('good. With a connection pooler')
      expect((await check({}, { DATABASE_URL: `${url}?sslmode=no-verify` })).wrong).toEqual({ [point]: certificate })
    } finally {
      await set('ALTER SYSTEM RESET ssl')
      await set('SELECT pg_reload_conf()')
    }
  })

  it.each([[[]], [['http://localhost']], [['https://localhost/login']], [['https://a.example', 'https://b.example']], [['0599123456']]])(
    'refuses the arguments %j without repeating them', async (args) => {
      const result = await runScript('check:deployment', { args })
      expect(result).toMatchObject({ status: 1, stdout: '' })
      expect(result.stderr).toMatch(/^Usage: npm run check:deployment -- https:\/\/the-address-of-the-site[^\n]*\n$/)
    })
})

it('wants as much free memory as the program of the answers may use', () => {
  const maker = readFileSync('src/lib/ready-results/answers-maker.mjs', 'utf8')
  const most = Number(/maxMemory: ([\d_]+)/.exec(maker)![1].replaceAll('_', ''))
  expect(memoryFinding(most)).toEqual({ isGood: true, text: 'good' })
  expect(memoryFinding(most - 1)).toMatchObject({ isGood: false, text: expect.stringContaining('only 1.9 GB of memory are free') })
  expect(memoryFinding(null).isGood).toBe(true)
})

it.each([
  ['https://site.example', 'https://site.example/'], ['https://site.example:8443/', 'https://site.example:8443/'],
  ['https://user:pw@site.example', null], ['https://site.example/?a=1', null], ['https://site.example/#a', null], ['ftp://site.example', null], ['', null],
])('reads the address %j', (text, href) => expect(readSiteAddress(text)?.href ?? null).toBe(href))

describe('the storage of the backups', () => {
  const calls: string[] = []
  const storage = (problem: Partial<Record<'put' | 'remove', string>>) => () => {
    calls.length = 0
    const call = (name: 'put' | 'remove') => async (key: string) => {
      calls.push(`${name} ${key.split('-')[0]}`)
      if (problem[name]) throw new StorageError(problem[name])
    }
    return { put: call('put'), remove: call('remove') } as unknown as BookStorage
  }

  it('is good when the key may only add, and never reads', async () => {
    expect(await checkAddOnlyStorage(storage({ remove: 'DELETE_403_AccessDenied' }))).toEqual({ problem: null, canDelete: false })
    expect(calls).toEqual(['put hourly/storage', 'remove hourly/storage'])
    expect(await checkAddOnlyStorage(storage({}))).toEqual({ problem: null, canDelete: true })
    // Nobody knows whether the key could delete
    expect(await checkAddOnlyStorage(storage({ remove: 'DELETE_TIMEOUT' })))
      .toEqual({ problem: 'removing the test file, which must be refused: DELETE_TIMEOUT', canDelete: false })
  })

  it('names the code when it cannot write, or has no settings', async () => {
    expect(await checkAddOnlyStorage(storage({ put: 'AccessDenied' }))).toMatchObject({ problem: 'writing the test file: AccessDenied' })
    expect(await checkAddOnlyStorage(() => { throw new Error('https://secret') })).toMatchObject({ problem: 'writing the test file: FAILED' })
  })
})
