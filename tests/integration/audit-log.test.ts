import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditLog, recordAuditLogs, type AuditEntry } from '@/lib/audit'
import { db } from '@/lib/db'
import { computeIdNumberHmac } from '@/lib/security'
import { captureOutput, expectNoSecrets, findSecrets } from './setup/no-secrets'

const BLOCKED = 'Audit logs cannot be modified or deleted'

describe('the audit log', () => {
  let id: string

  const readAll = () => db.$queryRaw`SELECT * FROM audit_logs ORDER BY id`

  async function expectBlocked(change: () => Promise<unknown>) {
    const before = await readAll()
    await expect(change()).rejects.toThrow(BLOCKED)
    expect(await readAll()).toEqual(before)
    expect(before).toHaveLength(1)
  }

  beforeAll(async () => {
    const entry = await db.auditLog.create({
      data: { action: 'test', details: { reason: 'test' }, ipAddress: '127.0.0.1' },
    })
    id = entry.id
  })

  it('accepts a new entry, also without a user', async () => {
    expect(await db.auditLog.findUnique({ where: { id } })).toMatchObject({
      userId: null,
      action: 'test',
      details: { reason: 'test' },
      ipAddress: '127.0.0.1',
    })
  })

  it('refuses UPDATE', async () => {
    await expectBlocked(() => db.$executeRaw`UPDATE audit_logs SET action = 'modified'`)
    await expectBlocked(() => db.auditLog.update({ where: { id }, data: { action: 'modified' } }))
  })

  it('refuses DELETE', async () => {
    await expectBlocked(() => db.$executeRaw`DELETE FROM audit_logs`)
    await expectBlocked(() => db.auditLog.delete({ where: { id } }))
  })

  it('refuses TRUNCATE, also through the users table', async () => {
    await expectBlocked(() => db.$executeRaw`TRUNCATE audit_logs`)
    await expectBlocked(() => db.$executeRaw`TRUNCATE users CASCADE`)
  })
})

describe('the activation attempts limit', () => {
  it('accepts 5 attempts and refuses 6', async () => {
    const { id: userId } = await db.user.create({
      data: {
        fullName: 'مستخدم تجريبي',
        phoneNumber: '0599000201',
        idNumberHmac: 'audit-test-hmac',
        idNumberLast4: '0000',
        role: 'STUDENT',
      },
    })
    const code = { userId, codeHash: 'x', expiresAt: new Date() }
    const { id } = await db.activationCode.create({ data: { ...code, attempts: 5 } })

    const addOne = { where: { id }, data: { attempts: { increment: 1 } } }
    await expect(db.activationCode.update(addOne)).rejects.toThrow('activation_attempts_limit')
    await expect(db.activationCode.create({ data: { ...code, attempts: 6 } })).rejects.toThrow(
      'activation_attempts_limit'
    )
    expect(await db.activationCode.findMany({ where: { userId } })).toMatchObject([{ attempts: 5 }])
  })
})

describe('recordAuditLog', () => {
  const count = () => db.auditLog.count({ where: { action: 'account_name_updated' } })

  const newUser = (idNumberHmac: string) => ({
    fullName: 'مستخدم تجريبي',
    phoneNumber: '0599000202',
    idNumberHmac,
    idNumberLast4: '0000',
    role: 'STUDENT' as const,
  })

  it('saves the entry together with the change', async () => {
    const { id } = await db.$transaction(async (tx) => {
      const user = await tx.user.create({ data: newUser('audit-test-saved') })
      await recordAuditLog(tx, user.id, 'account_created', { role: user.role }, '203.0.113.5')
      return user
    })
    expect(await db.auditLog.findMany({ where: { userId: id } })).toMatchObject([
      { action: 'account_created', details: { role: 'STUDENT' }, ipAddress: '203.0.113.5' },
    ])
  })

  it('leaves no entry when the transaction is rolled back', async () => {
    const before = await db.auditLog.count()
    const change = db.$transaction(async (tx) => {
      const user = await tx.user.create({ data: newUser('audit-test-rolled-back') })
      await recordAuditLog(tx, user.id, 'account_created', {}, null)
      expect(await tx.auditLog.count()).toBe(before + 1)
      throw new Error('stop')
    })
    await expect(change).rejects.toThrow('stop')
    expect(await db.auditLog.count()).toBe(before)
    expect(await db.user.count({ where: { idNumberHmac: 'audit-test-rolled-back' } })).toBe(0)
  })

  it('undoes the change when the entry cannot be saved', async () => {
    const noSuchUser = '00000000-0000-4000-8000-000000000000'
    const change = db.$transaction(async (tx) => {
      await tx.user.create({ data: newUser('audit-test-no-entry') })
      await recordAuditLog(tx, noSuchUser, 'account_created', {}, null)
    })
    await expect(change).rejects.toMatchObject({ code: 'P2003' })
    expect(await db.user.count({ where: { idNumberHmac: 'audit-test-no-entry' } })).toBe(0)
  })

  it('accepts no user and no IP address', async () => {
    expect(await count()).toBe(0)
    await db.$transaction((tx) => recordAuditLog(tx, null, 'account_name_updated', {}, null))
    expect(await count()).toBe(1)
    expect(
      await db.auditLog.findFirst({ where: { action: 'account_name_updated' } })
    ).toMatchObject({ userId: null, ipAddress: null, details: {} })
  })
})

it('knows every audit action of academic-structure', () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, '../..', file), 'utf8')
  const requirements = read('.kiro/specs/academic-structure/requirements.md')
  const table = requirements.slice(requirements.indexOf('\n21.1 '), requirements.indexOf('\n21.2 '))
  const actions = [...table.matchAll(/`(\w+)`/g)].map(([, action]) => action)
  expect(actions).toHaveLength(26)
  const known = read('src/lib/audit/index.ts')
  expect(actions.filter((action) => !known.includes(`| '${action}'\n`))).toEqual([])
})

describe('recordAuditLogs', () => {
  const entry = (details: AuditEntry['details'], userId: string | null = null): AuditEntry => ({
    userId,
    action: 'class_student_added',
    details,
    ipAddress: '203.0.113.6',
  })
  const saved = () => db.auditLog.findMany({ where: { action: 'class_student_added' } })

  it('saves all entries', async () => {
    await db.$transaction((tx) => recordAuditLogs(tx, [entry({ n: 1 }), entry({ n: 2 })]))
    const entries = await saved()
    expect(entries.map(({ details }) => details)).toEqual(expect.arrayContaining([{ n: 1 }, { n: 2 }]))
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({ userId: null, ipAddress: '203.0.113.6' })
  })

  it('saves none when one of them fails', async () => {
    const before = await saved()
    const noSuchUser = '00000000-0000-4000-8000-000000000000'
    const change = db.$transaction((tx) => recordAuditLogs(tx, [entry({ n: 3 }), entry({ n: 4 }, noSuchUser)]))
    await expect(change).rejects.toMatchObject({ code: 'P2003' })
    expect(await saved()).toEqual(before)
  })
})

// Other tests trust this helper, so it must fail when a secret is there
describe('the search for secrets', () => {
  const ID = '012345678'
  const PASSWORD = `pass'word "one" كلمة`
  const CODE = '004217'
  const secrets = { idNumbers: [ID], passwords: [PASSWORD], codes: [CODE] }

  const cases: [string, () => unknown, string][] = [
    ['an ID number', () => ID, 'an ID number'],
    ['an ID number inside a text', () => `login of ${ID} failed`, 'an ID number'],
    ['an ID number in Arabic digits', () => '٠١٢٣٤٥٦٧٨', 'an ID number'],
    ['an ID number with spaces', () => '012 345 678', 'an ID number'],
    ['an ID number that the test did not name', () => '987654321', '9 digits like an ID number'],
    ['a password', () => PASSWORD, 'a password'],
    ['a code', () => `code: ${CODE}.`, 'an activation code'],
    ['an HMAC value', () => computeIdNumberHmac(ID), 'an HMAC value'],
    ['an HMAC value in capital letters', () => computeIdNumberHmac(ID).toUpperCase(), 'an HMAC value'],
    ['an HMAC value that the test did not name', () => 'a1'.repeat(32), '64 hex characters like an HMAC value'],
    ['HMAC_SECRET', () => process.env.HMAC_SECRET, 'HMAC_SECRET'],
    ['a password hash', () => '$argon2id$v=19$m=19456', 'a password hash'],
  ]

  let output: unknown[]

  beforeEach(() => {
    output = captureOutput()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('accepts the entries that exist, and normal output', async () => {
    console.log('login failed', { attemptType: 'login', phone: '0599004217', last4: '5678' }, new Date())
    console.error(new Error('stop'))
    expect(output).toHaveLength(4)
    await expectNoSecrets(output, secrets)
  })

  it.each(cases)('finds %s in the output', async (_case, value, name) => {
    console.log('before', value())
    await expect(expectNoSecrets(output, secrets)).rejects.toThrow(`the output contains ${name}`)
  })

  it.each(['log', 'info', 'warn', 'error', 'debug'] as const)('listens to console.%s', async (method) => {
    console[method](`${ID}`)
    await expect(expectNoSecrets(output, secrets)).rejects.toThrow('an ID number')
  })

  it('listens to the process streams', async () => {
    process.stdout.write(ID)
    process.stderr.write(PASSWORD)
    const result = expectNoSecrets(output, secrets)
    await expect(result).rejects.toThrow(/contains an ID number[^]*contains a password/)
  })

  it('looks inside objects, lists, errors and their causes', () => {
    const deep = { a: [{ b: { c: { d: { e: PASSWORD } } } }] }
    expect(findSecrets(deep, secrets)).toEqual(['a password'])
    expect(findSecrets({ [PASSWORD]: 1 }, secrets)).toEqual(['a password'])
    expect(findSecrets(new Error('x', { cause: new Error(PASSWORD) }), secrets)).toEqual(['a password'])
    expect(findSecrets(Object.assign(new Error('x'), { meta: { id: ID } }), secrets)).toContain('an ID number')
  })

  it('never shows the secret in its own error', async () => {
    console.log(ID, PASSWORD, CODE)
    const error = await expectNoSecrets(output, secrets).catch((reason: Error) => reason)
    expect(error).toBeInstanceOf(Error)
    expect(findSecrets((error as Error).message, secrets)).toEqual([])
  })

  // Last, because an audit entry can never be deleted
  it.each(cases)('finds %s in the audit entries', async (_case, value, name) => {
    const details = { note: [{ text: value() as string }] }
    const { id } = await db.auditLog.create({ data: { action: 'test', details } })
    await expect(expectNoSecrets([], secrets)).rejects.toThrow(`the audit entry ${id} contains ${name}`)
  })
})
