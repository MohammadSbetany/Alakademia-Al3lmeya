import { redirectOf } from './setup/next-mocks'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import { db } from '@/lib/db'
import { lockAdminCreation } from '@/lib/db/queries/users'
import { computeIdNumberHmac } from '@/lib/security'
import { findSecrets } from './setup/no-secrets'
import { comeFrom, formData } from './setup/people'
import { runScript } from './setup/run-script'
import { waitingForLocks } from './setup/locks'
import { checkTestDatabase, recreateDatabase, siteDatabaseUrl, templateDatabase, testDatabase } from './setup/test-db'

const DONE = 'Admin account created. The admin can now log in with the phone number and ID number.\n'
const ID = '123456789'

const args = (values: Record<string, string>) =>
  Object.entries(values).map(([name, value]) => `--${name}=${value}`)
const DATABASE = checkTestDatabase(siteDatabaseUrl()).name
const FIRST = `Database: ${DATABASE}\nThis creates the FIRST admin: the site has no admin yet.\n`
const ANOTHER = `Database: ${DATABASE}\nThis creates ANOTHER admin: the site already has at least one.\n`
const VALID = { database: DATABASE, name: 'مدير تجريبي', phone: '+970 59-900-0001', id: ID }

const run = (values: Record<string, string> = VALID) => runScript('create-admin', { args: args(values) })

async function savedRows() {
  return [await db.user.count(), await db.auditLog.count()]
}

describe('create-admin', () => {
  it.each([
    ['an unknown argument', [...args(VALID), '--role=ADMIN'], 'Usage:'],
    ['a value without its name', [ID], 'Usage:'],
    ['an empty name', args({ ...VALID, name: '   ' }), 'name'],
    ['a long name', args({ ...VALID, name: 'م'.repeat(101) }), 'name'],
    ['a name with an ID number', args({ ...VALID, name: 'مدير 987654321' }), 'name'],
    ['an invalid phone', args({ ...VALID, phone: '12345' }), 'phone'],
    // The command shows no warning, so it takes only the usual numbers
    ['a phone of another country', args({ ...VALID, phone: '+962791234567' }), 'phone'],
    ['a passport', args({ ...VALID, id: 'A1234567' }), 'ID number'],
    ['a short ID', args({ ...VALID, id: '12345678' }), 'ID number'],
    ['a long ID', args({ ...VALID, id: '1234567890' }), 'ID number'],
  ])('refuses %s and saves nothing', async (_case, typed, message) => {
    const result = await runScript('create-admin', { args: typed })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain(message)
    expect(result.stderr).not.toContain('12345678')
    expect(await savedRows()).toEqual([0, 0])
  })

  it.each([
    ['no input', ''],
    ['input that ends after the name of the database', `${DATABASE}\n`],
    ['input that ends after the name', `${DATABASE}\nمدير\n`],
    ['input that ends before the ID number', `${DATABASE}\nمدير\n0599000001\n`],
  ])('asks for the values, and saves nothing with %s', async (_case, input) => {
    const result = await runScript('create-admin', { input })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain('The input ended before all values were given')
    expect(await savedRows()).toEqual([0, 0])
  })

  it.each([
    ['name', '\n0599000001\n123456789\n'],
    ['phone', 'مدير\n12345\n123456789\n'],
    ['ID number', 'مدير\n0599000001\n87654321\n'],
    ['ID number', 'مدير\n0599000001\n1234567890\n'],
  ])('refuses an invalid %s from stdin without repeating it', async (message, input) => {
    const result = await runScript('create-admin', { input: `${DATABASE}\n${input}` })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain(message)
    expect(result.stderr).not.toMatch(/12345|87654321|0599000001/)
    expect(await savedRows()).toEqual([0, 0])
  })

  it.each([
    ['typed', [], 'alakademia_dev\nمدير\n0599000001\n123456789\n'],
    ['given as an argument', args({ ...VALID, database: 'alakademia_dev' }), ''],
  ])('stops at another name of the database, %s, before it asks for a number', async (_case, typed, input) => {
    const result = await runScript('create-admin', { args: typed, input })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain(FIRST)
    expect(result.stderr).toContain('This is not the name of the database. Nothing was changed.')
    expect(result.stderr).not.toMatch(/Full name|ID number|123456789/)
    expect(await savedRows()).toEqual([0, 0])
  })

  it('does not wait for ever when stdin stays open', async () => {
    const result = await runScript('create-admin', { input: null })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain('The input ended')
    expect(await savedRows()).toEqual([0, 0])
  }, 15_000)

  it('does not read a .env file', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'alakademia-env-'))
    writeFileSync(join(folder, '.env'), `DATABASE_URL=${siteDatabaseUrl()}\n`)
    try {
      const result = await runScript('create-admin', {
        args: args(VALID),
        env: { DATABASE_URL: undefined },
        cwd: folder,
      })
      expect(result).toMatchObject({ status: 1, stdout: '' })
      expect(result.stderr).toContain('DATABASE_URL is missing')
    } finally {
      rmSync(folder, { recursive: true })
    }
  })

  it('says only the kind of a database error', async () => {
    const url = 'postgresql://alakademia:alakademia_local@localhost:1/alakademia_test'
    const result = await runScript('create-admin', { args: args(VALID), env: { DATABASE_URL: url } })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain('Failed:')
    expect(result.stderr).not.toMatch(/123456789|alakademia_local/)
  })

  it('creates the first admin of an empty site, says so, prints neither number and writes system_initialized', async () => {
    const result = await run()
    expect(result).toEqual({ status: 0, stdout: DONE, stderr: FIRST })

    const user = await db.user.findUniqueOrThrow({ where: { idNumberHmac: computeIdNumberHmac(ID) } })
    expect(user).toMatchObject({
      fullName: VALID.name,
      phoneNumber: '0599000001',
      idNumberLast4: '6789',
      role: 'ADMIN',
      deactivatedAt: null,
    })

    const [entry, ...others] = await db.auditLog.findMany()
    expect(others).toEqual([])
    expect(entry).toMatchObject({
      action: 'system_initialized',
      userId: null,
      ipAddress: null,
      details: { accountId: user.id, name: VALID.name, role: 'ADMIN' },
    })
    // Exactly these: no phone number and nothing of the ID number, because an entry is never deleted
    expect(entry.details).toEqual({ accountId: user.id, name: VALID.name, role: 'ADMIN' })
    expect(findSecrets(entry, { idNumbers: [ID] })).toEqual([])
  })

  it('creates another admin after that, also when the first is deactivated, says so and writes admin_created', async () => {
    await db.user.updateMany({ data: { deactivatedAt: new Date() } })
    const person = { phoneNumber: '0599000003', idNumber: '423456789' }
    const result = await run({ ...VALID, name: 'مدير', phone: person.phoneNumber, id: person.idNumber })
    expect(result).toEqual({ status: 0, stdout: DONE, stderr: ANOTHER })
    const user = await db.user.findUniqueOrThrow({ where: { idNumberHmac: computeIdNumberHmac(person.idNumber) } })
    const entry = await db.auditLog.findFirstOrThrow({ where: { action: 'admin_created' } })
    expect(entry).toMatchObject({ userId: null, ipAddress: null })
    expect(entry.details).toEqual({ accountId: user.id, name: 'مدير', role: 'ADMIN' })

    comeFrom('10.0.0.1')
    expect(await redirectOf(() => loginUser(null, formData(person)))).toBe('/admin/dashboard')
  })

  it.each([
    ['all values', [], `${DATABASE}\nمدير\n0599000004\n523456789\n`, '523456789'],
    ['the ID number only', args({ database: DATABASE, name: 'مدير', phone: '0599000004' }), '623456789\n', '623456789'],
  ])('reads %s from stdin and never shows the phone or ID number', async (_case, typed, input, id) => {
    const result = await runScript('create-admin', { args: typed, input })
    expect(result.status).toBe(0)
    expect(result.stdout).toBe(DONE)
    expect(result.stderr).not.toContain(id)
    expect(result.stderr).not.toContain('0599000004')
    expect(result.stderr.includes('Full name:')).toBe(typed.length === 0)
    const user = await db.user.findUniqueOrThrow({ where: { idNumberHmac: computeIdNumberHmac(id) } })
    expect(user).toMatchObject({ role: 'ADMIN', phoneNumber: '0599000004' })
  })

  it('refuses a duplicate ID number, also in Arabic digits', async () => {
    const before = await savedRows()
    const result = await run({ ...VALID, phone: '0599000002', id: '١٢٣٤٥٦٧٨٩' })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain('already exists')
    expect(await savedRows()).toEqual(before)
  })

  it('creates one account when the same ID is sent twice at the same moment', async () => {
    const values = { ...VALID, id: '223456789' }
    const results = await Promise.all([run(values), run(values)])
    expect(results.map((result) => result.status).sort()).toEqual([0, 1])
    expect(await db.user.count({ where: { idNumberHmac: computeIdNumberHmac(values.id) } })).toBe(1)
  })

  it('adds more admins, who may share a phone', async () => {
    const before = await db.user.count({ where: { role: 'ADMIN' } })
    expect(await run({ ...VALID, id: '323456789' })).toMatchObject({ status: 0 })
    expect(await db.user.count({ where: { role: 'ADMIN' } })).toBe(before + 1)
  })

  it('creates one first admin when it runs twice at the same moment on an empty site', async () => {
    await db.$disconnect()
    await recreateDatabase(testDatabase().url, templateDatabase().url)
    const ids = ['723456789', '823456789']
    const results = await db.$transaction(async (tx) => {
      // Both have seen the empty site, and wait here to save
      await lockAdminCreation(tx)
      const runs = ids.map((id) => run({ ...VALID, id }))
      // Two new processes can take some seconds to start
      await vi.waitFor(() => waitingForLocks(2), { timeout: 12_000 })
      return { runs }
    }, { timeout: 20_000 }).then(({ runs }) => Promise.all(runs))
    expect(results.map(({ status }) => status).sort()).toEqual([0, 1])
    const refused = results.find(({ status }) => status === 1)!
    expect(refused.stderr).toContain(FIRST)
    expect(refused.stderr).toContain('An admin account already exists')
    expect(refused.stderr).not.toMatch(/[78]23456789|0599000001/)
    expect(await savedRows()).toEqual([1, 1])
    expect(await db.auditLog.count({ where: { action: 'system_initialized' } })).toBe(1)
  })
})
