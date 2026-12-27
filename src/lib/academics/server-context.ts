import { headers } from 'next/headers'
import type { Role } from '@/generated/prisma/client'
import { requireAuth } from '@/lib/auth'
import { getTrustedIpAddress } from '@/lib/security'
import type { ChangeContext } from './change'

/**
 * The first line of every Server Action of the academic structure. Visitors are redirected to the login.
 * Null: this role may not run the action, so it returns fail('auth.actionForbidden') at once (20.2).
 * The person always comes from the session, never from the input.
 */
export async function authorizeChange(allowedRoles: Role[]): Promise<ChangeContext | null> {
  const { user } = await requireAuth()
  if (!allowedRoles.includes(user.role)) return null
  return {
    actor: { id: user.id, role: user.role },
    ipAddress: getTrustedIpAddress(await headers()),
    clock: () => new Date(),
  }
}
