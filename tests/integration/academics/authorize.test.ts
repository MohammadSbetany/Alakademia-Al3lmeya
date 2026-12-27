import { clearCookies, redirectOf } from '../setup/next-mocks'
import { refresh } from 'next/cache'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { createSubjectAction } from '@/app/actions/subjects'
import { authorizeChange, type ChangeContext } from '@/lib/academics'
import { runChange } from '@/lib/academics/change'
import { editAccount } from '@/lib/accounts'
import { setSessionCookie } from '@/lib/auth'
import { db } from '@/lib/db'
import { waitForKeys } from '@/lib/db/queries/rate-limits'
import { waitingForLocks } from '../setup/locks'
import { logIn, logInAs } from '../setup/log-in'
import { newPerson } from '../setup/people'
import { codes, user } from './world'

const ROLES: Role[] = ['ADMIN', 'TEACHER', 'STUDENT']

const change = (ctx: ChangeContext) => runChange(ctx, async () => ({ success: true, data: null }))

beforeEach(() => {
  clearCookies()
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('authorizeChange', () => {
  const lists: Role[][] = [['ADMIN'], ['TEACHER'], ['ADMIN', 'TEACHER'], []]
  const cases = lists.flatMap((allowed) => ROLES.map((role) => ({ role, allowed })))

  it.each(cases)('$role where $allowed may change data', async ({ role, allowed }) => {
    const { id, ipAddress } = await logInAs(role)
    const ctx = await authorizeChange(allowed)
    if (!allowed.includes(role)) {
      expect(ctx).toBeNull()
      return
    }
    expect(ctx).toEqual({ actor: { id, role, fromSession: true }, ipAddress, clock: expect.any(Function) })
    // Compiles only while the type says that this is a user, never 'automatic'
    const { id: actorId, role: actorRole }: { id: string; role: Role } = ctx!.actor
    expect([actorId, actorRole]).toEqual([id, role])
    expect(Math.abs(ctx!.clock().getTime() - Date.now())).toBeLessThan(1_000)
  })

  it('redirects a visitor without a session to the login page', async () => {
    expect(await redirectOf(() => authorizeChange(['ADMIN']))).toBe('/login')
  })

  it('redirects a session that has expired, that is unknown, or of a deactivated admin', async () => {
    const EXPIRED = '/login?expired=1'
    const { id: expired } = await logInAs('ADMIN')
    await db.session.update({ where: { userId: expired }, data: { expiresAt: new Date(Date.now() - 1) } })
    expect(await redirectOf(() => authorizeChange(['ADMIN']))).toBe(EXPIRED)

    const { id: former } = await logInAs('ADMIN')
    await db.user.update({ where: { id: former }, data: { deactivatedAt: new Date() } })
    expect(await redirectOf(() => authorizeChange(['ADMIN']))).toBe(EXPIRED)

    await setSessionCookie('0'.repeat(64), false)
    expect(await redirectOf(() => authorizeChange(['ADMIN']))).toBe(EXPIRED)
  })

  it('takes the role from the database, also when it changes during the session', async () => {
    const { id } = await logInAs('ADMIN')
    await db.user.update({ where: { id }, data: { role: 'STUDENT' } })
    expect(await authorizeChange(['ADMIN'])).toBeNull()
  })

  it('gives a context that is checked again when the change is saved', async () => {
    const { id } = await logInAs('ADMIN')
    const ctx = (await authorizeChange(['ADMIN']))!
    expect(codes(await change(ctx))).toBe('saved')
    // Between the check and the change
    await db.user.update({ where: { id }, data: { role: 'TEACHER' } })
    expect(codes(await change(ctx))).toBe('auth.actionForbidden')
    await db.user.update({ where: { id }, data: { role: 'ADMIN', deactivatedAt: new Date() } })
    expect(codes(await change(ctx))).toBe('auth.actionForbidden')
  })

  // Someone uses the login of an admin, and sends one request after the other to keep it (20.12)
  it('gives a context that saves nothing when the sessions end while the change waits', async () => {
    const stolen = await logInAs('ADMIN')
    const real = { id: await user('ADMIN'), ipAddress: null }
    const name = `مادة ${stolen.id}`
    let answer!: Promise<unknown>
    await db.$transaction(async (tx) => {
      await waitForKeys(tx, ['academic-structure'])
      answer = createSubjectAction({ name })
      await waitingForLocks(1)
      const numbers = { phoneNumber: newPerson().phoneNumber, idNumber: '' }
      expect((await editAccount(real, { id: stolen.id, fullName: 'مدير', ...numbers })).success).toBe(true)
    })
    expect(await answer).toEqual({ success: false, error: 'auth.sessionExpired' })
    expect(await db.subject.count({ where: { name } })).toBe(0)
  })

  it('gives a context that still works after a newer login', async () => {
    const { id } = await logInAs('ADMIN')
    const ctx = (await authorizeChange(['ADMIN']))!
    await logIn(id)
    expect(codes(await change(ctx))).toBe('saved')
  })
})

it('the test setup has a refresh() that works outside of Next.js', () => {
  refresh()
  expect(refresh).toHaveBeenCalledTimes(1)
})
