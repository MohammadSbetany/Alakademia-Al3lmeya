import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'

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
