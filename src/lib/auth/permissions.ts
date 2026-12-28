import { redirect } from 'next/navigation'
import { cache } from 'react'
import type { Role } from '@/generated/prisma/client'
import { examPath } from './exam-link'
import { readSessionCookie, validateSession, type CurrentUser } from './session'

const DASHBOARDS: Record<Role, string> = {
  ADMIN: '/admin/dashboard',
  TEACHER: '/teacher/dashboard',
  STUDENT: '/student/dashboard',
}

export function dashboardPath(role: Role): string {
  return DASHBOARDS[role]
}

/** One question to the database for a page and what Next.js draws around it. An action is no page, so it always asks */
const sessionUser = cache(validateSession)

/**
 * Call it first in every page, Server Action and API route that is not public.
 * Never inside try/catch: a redirect works by throwing.
 * The exam pages give the ID from readExamId(), so the login returns to the exam.
 */
export async function requireAuth(examId: string | null = null): Promise<{ user: CurrentUser }> {
  const token = await readSessionCookie()
  if (!token) redirect(examId ? `/login?exam=${examId}` : '/login')

  const user = await sessionUser(token)
  if (!user) redirect(examId ? `/login?expired=1&exam=${examId}` : '/login?expired=1')
  return { user }
}

/** Only for a page that does not exist: it has no private data, so it also opens without a login, or when the database is down */
export async function findVisitor(): Promise<CurrentUser | null> {
  const token = await readSessionCookie()
  return token ? sessionUser(token).catch(() => null) : null
}

/** Only for the login page: a user who is logged in goes to their dashboard, or to the exam of the link */
export async function redirectLoggedIn(examId: string | null = null): Promise<void> {
  const token = await readSessionCookie()
  const user = token ? await validateSession(token) : null
  if (user) redirect(examId ? examPath(examId) : dashboardPath(user.role))
}

/** Not async: a forgotten `await` would let the page continue */
export function requireRole(user: CurrentUser, allowedRoles: Role[]): void {
  if (!allowedRoles.includes(user.role)) redirect('/403')
}
