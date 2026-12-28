import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateIdentity } from 'age-encryption'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { secretCheckValue } from '@/lib/operations/secret-check'
import { findSecrets } from '../setup/no-secrets'
import { runScript } from '../setup/run-script'
import { checkTestDatabase, siteDatabaseUrl } from '../setup/test-db'

// Commands read .env, which can have the secret of another database. What they save with it, nobody could use

const DATABASE = checkTestDatabase(siteDatabaseUrl()).name
const OTHER = { HMAC_SECRET: 'of-development-'.padEnd(40, 'z') }
const ADMIN = { ADMIN_NAME: 'مدير', ADMIN_PHONE: '0599000001', ADMIN_ID_NUMBER: '123456789' }
const folder = mkdtempSync(join(tmpdir(), 'alakademia_test_other_secret_'))
const key = join(folder, 'key.txt')
const STORAGE = { STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: folder }
const COMMANDS: [string, Parameters<typeof runScript>[1]][] = [
  ['create-admin', { args: [`--database=${DATABASE}`, '--name=مدير', '--phone=0599000002', '--id=223456789'] }],
  ['seed:prod', { env: ADMIN }],
  ['seed:dev', { env: STORAGE }],
  ['restore:books', { env: STORAGE, args: [folder, key] }],
]
const run = (name: string, { env, ...options }: NonNullable<(typeof COMMANDS)[0][1]>, more = {}) =>
  runScript(name, { ...options, env: { ...env, ...more } })

beforeAll(async () => writeFileSync(key, await generateIdentity()))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

it.each(COMMANDS)('%s refuses another HMAC_SECRET than the one of the database, and changes nothing', async (name, options) => {
  const value = secretCheckValue()
  await db.siteState.upsert({ where: { name: 'secret_check' }, create: { name: 'secret_check', value, updatedAt: new Date() }, update: {} })
  const { status, stdout, stderr } = await run(name, options!, OTHER)
  expect([status, stdout]).toEqual([1, ''])
  expect(stderr).toContain('HMAC_SECRET or HMAC_SECRET_EXTRA is not the one of this database')
  expect(findSecrets(stderr, { idNumbers: ['123456789', '223456789'] })).toEqual([])
  expect(stderr).not.toContain(OTHER.HMAC_SECRET)
  expect([await db.user.count(), await db.auditLog.count()]).toEqual([0, 0])
})

it('create-admin works with the right secret, and seed:prod before the first start of the site, when no value is saved', async () => {
  await db.siteState.deleteMany()
  expect(await run('seed:prod', { env: ADMIN })).toMatchObject({ status: 0 })
  expect(await db.siteState.count()).toBe(0)
  await db.siteState.create({ data: { name: 'secret_check', value: secretCheckValue(), updatedAt: new Date() } })
  expect(await run(...COMMANDS[0] as [string, object])).toMatchObject({ status: 0 })
})

it('create-admin and seed:prod do not start in production without STORAGE_DRIVER, and save nothing', async () => {
  const before = await db.user.count()
  for (const [name, options] of COMMANDS.slice(0, 2)) {
    const { status, stdout, stderr } = await run(name, options!, { NODE_ENV: 'production' })
    expect([status, stdout]).toEqual([1, ''])
    expect(stderr).toContain('STORAGE_DRIVER is missing')
    expect(findSecrets(stderr, { idNumbers: ['123456789', '223456789'] })).toEqual([])
  }
  expect(await db.user.count()).toBe(before)
})

it('restore:books needs the storage by name, and never takes the folder of a developer', async () => {
  for (const env of [{ STORAGE_LOCAL_DIR: undefined }, { STORAGE_DRIVER: 'local' }, { STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: '.storage' }]) {
    const { status, stderr } = await runScript('restore:books', { env, args: [folder, key] })
    expect([status, stderr]).toEqual([1, expect.stringContaining('STORAGE_')])
  }
  const good = await runScript('restore:books', { env: STORAGE, args: [folder, key] })
  expect(good.status).toBe(0)
  expect(good.stdout).toContain('Storage of the books: local')
  expect(good.stdout).not.toContain(folder)
})
