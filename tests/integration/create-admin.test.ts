import { redirectOf } from './setup/next-mocks'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { activateAccount } from '@/app/actions/auth'
import { checkActivationCode } from '@/lib/auth'
import { db } from '@/lib/db'
import { computeIdNumberHmac } from '@/lib/security'
import { findSecrets } from './setup/no-secrets'
import { comeFrom, formData } from './setup/people'
import { runScript } from './setup/run-script'
import { testDatabase } from './setup/test-db'

const CODE_LINE = /^Admin activation code \(valid 7 days\): (\d{6})\n$/
const ID = '123456789'

const args = (values: Record<string, string>) =>
  Object.entries(values).map(([name, value]) => `--${name}=${value}`)
const VALID = { name: 'مدير تجريبي', phone: '+970 59-900-0001', id: ID }

const run = (values: Record<string, string> = VALID) => runScript('create-admin', { args: args(values) })

async function savedRows() {
  return [await db.user.count(), await db.activationCode.count(), await db.auditLog.count()]
}

describe('create-admin', () => {
  it.each([
    ['no arguments', [], 'Usage:'],
    ['a missing name', args({ phone: '0599000001', id: ID }), 'Usage:'],
    ['an unknown argument', [...args(VALID), '--role=ADMIN'], 'Usage:'],
    ['a value without its name', [ID], 'Usage:'],
    ['an empty name', args({ ...VALID, name: '   ' }), 'name'],
    ['a long name', args({ ...VALID, name: 'م'.repeat(101) }), 'name'],
    ['an invalid phone', args({ ...VALID, phone: '12345' }), 'phone'],
    ['a short ID', args({ ...VALID, id: '12345678' }), 'ID number'],
    ['a long ID', args({ ...VALID, id: '1234567890' }), 'ID number'],
  ])('refuses %s and saves nothing', async (_case, typed, message) => {
    const result = await runScript('create-admin', { args: typed })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain(message)
    expect(result.stderr).not.toContain('12345678')
    expect(await savedRows()).toEqual([0, 0, 0])
  })

  it('does not read a .env file', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'alakademia-env-'))
    writeFileSync(join(folder, '.env'), `DATABASE_URL=${testDatabase().url}\n`)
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

  it('creates an admin, prints the code once and writes admin_created', async () => {
    const result = await run()
    expect(result).toMatchObject({ status: 0, stderr: '' })
    expect(result.stdout).toMatch(CODE_LINE)
    const code = result.stdout.match(CODE_LINE)![1]

    const user = await db.user.findUniqueOrThrow({ where: { idNumberHmac: computeIdNumberHmac(ID) } })
    expect(user).toMatchObject({
      fullName: VALID.name,
      phoneNumber: '0599000001',
      idNumberLast4: '6789',
      role: 'ADMIN',
      passwordHash: null,
      deactivatedAt: null,
    })
    expect(await checkActivationCode(user.id, code)).toMatchObject({ valid: true })

    const [entry, ...others] = await db.auditLog.findMany()
    expect(others).toEqual([])
    expect(entry).toMatchObject({
      action: 'admin_created',
      userId: null,
      ipAddress: null,
      details: { accountId: user.id, name: VALID.name, role: 'ADMIN' },
    })
    expect(findSecrets(entry, { idNumbers: [ID], codes: [code] })).toEqual([])
  })

  it('prints a code that works in the activation flow', async () => {
    const person = { phoneNumber: '0599000003', idNumber: '423456789' }
    const result = await run({ name: 'مدير', phone: person.phoneNumber, id: person.idNumber })
    const code = result.stdout.match(CODE_LINE)![1]

    comeFrom('10.0.0.1')
    const password = 'admin password 2026'
    const form = formData({ ...person, code, password, passwordConfirmation: password })
    expect(await redirectOf(() => activateAccount(null, form))).toBe('/admin/dashboard')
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
})
