import { redirectOf } from './setup/next-mocks'
import { describe, expect, it } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import { createFirstAdmin } from '@/lib/accounts'
import { db } from '@/lib/db'
import { computeIdNumberHmac } from '@/lib/security'
import { findSecrets } from './setup/no-secrets'
import { formData } from './setup/people'
import { runScript } from './setup/run-script'
import { recreateDatabase, templateDatabase, testDatabase } from './setup/test-db'

const DONE = 'Admin account created. The admin can now log in with the phone number and ID number.\n'
const ID = '123456789'
const ADMIN = { ADMIN_NAME: 'مدير تجريبي', ADMIN_PHONE: '0599000001', ADMIN_ID_NUMBER: ID }

const seed = (env: Record<string, string | undefined> = ADMIN) => runScript('seed:prod', { env })

async function savedRows() {
  return [await db.user.count(), await db.auditLog.count()]
}

// The audit log cannot be deleted, so an empty database is a new copy
async function emptyDatabase() {
  await db.$disconnect()
  await recreateDatabase(testDatabase().url, templateDatabase().url)
}

describe('the production seed', () => {
  it.each([
    ['ADMIN_NAME', undefined, 'ADMIN_NAME'],
    ['ADMIN_NAME', '  ', 'ADMIN_NAME'],
    ['ADMIN_PHONE', undefined, 'ADMIN_PHONE'],
    ['ADMIN_PHONE', '12345', 'phone'],
    ['ADMIN_ID_NUMBER', '', 'ADMIN_ID_NUMBER'],
    ['ADMIN_ID_NUMBER', '12345678', 'ID number'],
  ])('saves nothing when %s is %j', async (name, value, message) => {
    const result = await seed({ ...ADMIN, [name]: value })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain(message)
    expect(result.stderr).not.toContain('12345678')
    expect(await savedRows()).toEqual([0, 0])
  })

  it('creates one admin, who can log in, prints neither number and writes system_initialized', async () => {
    const result = await seed()
    expect(result).toEqual({ status: 0, stdout: DONE, stderr: '' })

    const user = await db.user.findUniqueOrThrow({ where: { idNumberHmac: computeIdNumberHmac(ID) } })
    expect(user).toMatchObject({ fullName: ADMIN.ADMIN_NAME, role: 'ADMIN' })
    expect(await savedRows()).toEqual([1, 1])
    const entry = await db.auditLog.findFirstOrThrow()
    expect(entry).toMatchObject({ action: 'system_initialized', userId: null })
    expect(entry.details).toEqual({ accountId: user.id, name: ADMIN.ADMIN_NAME, role: 'ADMIN' }) // No phone number
    expect(findSecrets(entry, { idNumbers: [ID] })).toEqual([])

    const form = formData({ phoneNumber: ADMIN.ADMIN_PHONE, idNumber: ID })
    expect(await redirectOf(() => loginUser(null, form))).toBe('/admin/dashboard')
  })

  it.each(['active', 'deactivated'])('refuses when there is an %s admin', async (state) => {
    if (state === 'deactivated') await db.user.updateMany({ data: { deactivatedAt: new Date() } })
    const before = await savedRows()
    const result = await seed({ ...ADMIN, ADMIN_ID_NUMBER: '223456789' })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain('An admin account already exists')
    expect(await savedRows()).toEqual(before)
  })

  it('is not stopped by teachers and students, but their ID numbers stay theirs', async () => {
    await emptyDatabase()
    await db.user.create({
      data: {
        fullName: 'طالب تجريبي',
        phoneNumber: '0599000002',
        idNumberHmac: computeIdNumberHmac(ID),
        idNumberLast4: '6789',
        role: 'STUDENT',
      },
    })
    const duplicate = await seed()
    expect(duplicate).toMatchObject({ status: 1, stdout: '' })
    expect(duplicate.stderr).toContain('already exists')
    expect(await savedRows()).toEqual([1, 0])

    expect(await seed({ ...ADMIN, ADMIN_ID_NUMBER: '323456789' })).toMatchObject({ status: 0 })
  })

  // Inside one process: separate processes rarely reach the database at the same moment
  it('creates one first admin when many are asked for at the same moment', async () => {
    await emptyDatabase()
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        createFirstAdmin({ fullName: 'مدير', phoneNumber: '0599000001', idNumber: `42345678${i}` })
      )
    )
    expect(results.filter((result) => result.success)).toHaveLength(1)
    expect(await savedRows()).toEqual([1, 1])
  })
})
