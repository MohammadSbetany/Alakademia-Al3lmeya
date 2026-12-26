import { redirect } from 'next/navigation'
import type { Role } from '@/generated/prisma/client'
import { readSessionCookie, validateSession, type CurrentUser } from './session'

const DASHBOARDS: Record<Role, string> = {
  ADMIN: '/admin/dashboard',
  TEACHER: '/teacher/dashboard',
  STUDENT: '/student/dashboard',
}

export function dashboardPath(role: Role): string {
  return DASHBOARDS[role]
}

/**
 * Call it first in every page, Server Action and API route that is not public.
 * Never inside try/catch: a redirect works by throwing.
 */
export async function requireAuth(): Promise<{ user: CurrentUser }> {
  const token = await readSessionCookie()
  if (!token) redirect('/login')

  const user = await validateSession(token)
  if (!user) redirect('/login?expired=1')
  return { user }
}

/** Not async: a forgotten `await` would let the page continue */
export function requireRole(user: CurrentUser, allowedRoles: Role[]): void {
  if (!allowedRoles.includes(user.role)) redirect('/403')
}
