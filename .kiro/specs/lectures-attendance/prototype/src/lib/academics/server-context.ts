import { headers } from 'next/headers'
import type { Role } from '@/generated/prisma/enums'
import { requireAuth } from '@/lib/auth'
import { getTrustedIpAddress } from '@/lib/security'
import type { ChangeContext } from './change'

/** Visitors are redirected to /login by requireAuth(). Null: this role may not run the action (20.2) */
export async function authorizeChange(roles: Role[]): Promise<(ChangeContext & { actor: { id: string; role: Role } }) | null> {
  const { user } = await requireAuth()
  if (!roles.includes(user.role)) return null
  return {
    actor: { id: user.id, role: user.role },
    ipAddress: getTrustedIpAddress(await headers()),
    clock: () => new Date(),
  }
}
