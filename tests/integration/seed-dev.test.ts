import { describe, expect, it } from 'vitest'
import { verifyPassword } from '@/lib/auth'
import { db } from '@/lib/db'
import { runScript } from './setup/run-script'

const PRODUCTION_ERROR = 'Development seed cannot run in production\n'

const seed = (env: Record<string, string | undefined> = {}) => runScript('seed:dev', { env })
const users = () => db.user.findMany({ orderBy: { phoneNumber: 'asc' } })

describe('the development seed', () => {
  it('refuses production with the exact error, before it looks at the database', async () => {
    for (const env of [{}, { DATABASE_URL: undefined, HMAC_SECRET: undefined }]) {
      expect(await seed({ ...env, NODE_ENV: 'production' })).toEqual({
        status: 1,
        stdout: '',
        stderr: PRODUCTION_ERROR,
      })
    }
    expect(await db.user.count()).toBe(0)
  })

  it.each([
    'postgresql://user:secret-pass@db.example.com:5432/alakademia',
    'postgresql://user:secret-pass@localhost:5432/alakademia_test?host=db.example.com',
  ])('refuses a database on another computer (%#)', async (url) => {
    const result = await seed({ DATABASE_URL: url })
    expect(result).toMatchObject({ status: 1, stdout: '' })
    expect(result.stderr).toContain('only on a database of this computer')
    expect(result.stderr).not.toContain('secret-pass')
  })

  it('creates one admin, two teachers and three students with a password', async () => {
    const result = await seed()
    expect(result).toMatchObject({ status: 0, stderr: '' })
    const password = result.stdout.match(/Password of every account that was created: (\S+)/)![1]

    const all = await users()
    expect(all.map((user) => user.role)).toEqual([
      'ADMIN',
      'TEACHER',
      'TEACHER',
      'STUDENT',
      'STUDENT',
      'STUDENT',
    ])
    for (const user of all) {
      expect(user.deactivatedAt).toBeNull()
      expect(await verifyPassword(user.passwordHash!, password)).toBe(true)
      expect(result.stdout).toContain(user.phoneNumber)
    }
  })

  it('changes and duplicates nothing when it runs again', async () => {
    const { id } = (await users())[1]
    await db.user.update({ where: { id }, data: { fullName: 'اسم جديد', passwordHash: null } })
    const before = await users()
    expect(await seed()).toMatchObject({ status: 0, stderr: '' })
    expect(await users()).toEqual(before)
  })

  it('adds only the accounts that are missing', async () => {
    const last = (await users())[5]
    await db.user.delete({ where: { id: last.id } })
    expect(await seed()).toMatchObject({ status: 0 })
    expect(await db.user.count()).toBe(6)
  })
})
