import { clearCookies, redirectOf } from '../setup/next-mocks'
import { refresh } from 'next/cache'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Outcome } from '@/lib/academics'
import { db } from '@/lib/db'
import { logInAs } from '../setup/log-in'
import { codes, unchanged } from './world'

type Action = (raw: unknown) => Promise<Outcome<unknown>>

/** `valid` is an input that an admin could save. `wrong` are inputs that the forms never send */
export function itIsAnAdminAction(action: Action, valid: () => object, wrong: Record<string, unknown>[]) {
  beforeEach(() => {
    clearCookies()
    vi.mocked(refresh).mockClear()
  })

  it.each(['TEACHER', 'STUDENT'] as const)('refuses a %s, and changes nothing', async (role) => {
    await logInAs(role)
    const input = valid()
    expect(codes(await unchanged(() => action(input)))).toBe('auth.actionForbidden')
    // Not even the check of the input answers them
    expect(codes(await unchanged(() => action({})))).toBe('auth.actionForbidden')
    expect(refresh).not.toHaveBeenCalled()
  })

  it('sends a visitor and a deactivated admin to the login page', async () => {
    const input = valid()
    expect(await unchanged(() => redirectOf(() => action(input)))).toBe('/login')
    const { id } = await logInAs('ADMIN')
    await db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
    expect(await unchanged(() => redirectOf(() => action(input)))).toBe('/login?expired=1')
  })

  it('refuses input that no form of the site sends', async () => {
    await logInAs('ADMIN')
    const extras = [{ actor: 'automatic' }, { role: 'ADMIN' }, ...wrong]
    for (const extra of extras) {
      const outcome = await unchanged(() => action({ ...valid(), ...extra }))
      expect([extra, codes(outcome)]).toEqual([extra, 'academics.staleData'])
    }
    for (const raw of [undefined, null, 'x', []]) {
      expect(codes(await unchanged(() => action(raw)))).toBe('academics.staleData')
    }
    expect(refresh).not.toHaveBeenCalled()
  })
}
