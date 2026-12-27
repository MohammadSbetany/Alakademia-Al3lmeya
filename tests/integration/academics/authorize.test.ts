import { clearCookies, redirectOf, setRequestHeaders } from '../setup/next-mocks'
import { refresh } from 'next/cache'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { authorizeChange, type ChangeContext } from '@/lib/academics'
import { runChange } from '@/lib/academics/change'
import { createSession, setSessionCookie } from '@/lib/auth'
import { db } from '@/lib/db'
import { codes, user } from './world'

const ROLES: Role[] = ['ADMIN', 'TEACHER', 'STUDENT']

async function logInAs(role: Role): Promise<string> {
  const id = await user(role)
  const { token } = await db.$transaction((tx) => createSession(tx, id, null, false))
  await setSessionCookie(token, false)
  return id
}

const change = (ctx: ChangeContext) => runChange(ctx, async () => ({ success: true, data: null }))

beforeEach(() => {
  clearCookies()
  setRequestHeaders({ 'x-real-ip': '203.0.113.7' })
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('authorizeChange', () => {
  const lists: Role[][] = [['ADMIN'], ['TEACHER'], ['ADMIN', 'TEACHER'], []]
  const cases = lists.flatMap((allowed) => ROLES.map((role) => ({ role, allowed })))

  it.each(cases)('$role where $allowed may change data', async ({ role, allowed }) => {
    const id = await logInAs(role)
    const ctx = await authorizeChange(allowed)
    if (!allowed.includes(role)) {
      expect(ctx).toBeNull()
      return
    }
    expect(ctx).toEqual({ actor: { id, role }, ipAddress: '203.0.113.7', clock: expect.any(Function) })
    expect(Math.abs(ctx!.clock().getTime() - Date.now())).toBeLessThan(1_000)
  })

  it('redirects a visitor without a session to the login page', async () => {
    expect(await redirectOf(() => authorizeChange(['ADMIN']))).toBe('/login')
  })

  it('redirects a session that has expired, that is unknown, or of a deactivated admin', async () => {
    const EXPIRED = '/login?expired=1'
    const expired = await logInAs('ADMIN')
    await db.session.update({ where: { userId: expired }, data: { expiresAt: new Date(Date.now() - 1) } })
    expect(await redirectOf(() => authorizeChange(['ADMIN']))).toBe(EXPIRED)

    const former = await logInAs('ADMIN')
    await db.user.update({ where: { id: former }, data: { deactivatedAt: new Date() } })
    expect(await redirectOf(() => authorizeChange(['ADMIN']))).toBe(EXPIRED)

    await setSessionCookie('0'.repeat(64), false)
    expect(await redirectOf(() => authorizeChange(['ADMIN']))).toBe(EXPIRED)
  })

  it('takes the role from the database, also when it changes during the session', async () => {
    const id = await logInAs('ADMIN')
    await db.user.update({ where: { id }, data: { role: 'STUDENT' } })
    expect(await authorizeChange(['ADMIN'])).toBeNull()
  })

  it('gives a context that is checked again when the change is saved', async () => {
    const id = await logInAs('ADMIN')
    const ctx = (await authorizeChange(['ADMIN']))!
    expect(codes(await change(ctx))).toBe('saved')
    // Between the check and the change
    await db.user.update({ where: { id }, data: { role: 'TEACHER' } })
    expect(codes(await change(ctx))).toBe('auth.actionForbidden')
    await db.user.update({ where: { id }, data: { role: 'ADMIN', deactivatedAt: new Date() } })
    expect(codes(await change(ctx))).toBe('auth.actionForbidden')
  })
})

it('the test setup has a refresh() that works outside of Next.js', () => {
  refresh()
  expect(refresh).toHaveBeenCalledTimes(1)
})
