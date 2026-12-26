import { headers } from 'next/headers'
import type { Role } from '@/generated/prisma/enums'
import { requireAuth } from '@/lib/auth/authorize-stub'
import { getTrustedIpAddress } from '@/lib/security'
import type { ChangeContext } from './change'

/** Visitors are redirected to /login by requireAuth(). Null: this role may not run the action (20.2) */
export async function authorizeChange(roles: Role[]): Promise<ChangeContext | null> {
  const { user } = await requireAuth()
  if (!roles.includes(user.role)) return null
  return {
    actor: { id: user.id, role: user.role },
    ipAddress: getTrustedIpAddress(await headers()),
    clock: () => new Date(),
  }
}
