import { createHash } from 'node:crypto'
import { cookies } from 'next/headers'
import type { Prisma, Role } from '@/generated/prisma/client'
import { env } from '@/lib/config/env'
import { db } from '@/lib/db'
import {
  deleteSessionByHash,
  deleteSessionsOfUser,
  findSessionEnd,
  findSessionUser,
  replaceSession,
} from '@/lib/db/queries/sessions'
import { newToken, SESSION_COOKIE } from '@/lib/security'

/** requireAuth() reads it. Only a route of the Pages Router, where that does not work, needs the name */
export { SESSION_COOKIE }
const DAY_SECONDS = 24 * 60 * 60

const secondsFor = (rememberMe: boolean) => (rememberMe ? 30 : 1) * DAY_SECONDS

// The database has only the hash, so a stolen copy of it cannot be used to log in
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

/** Only what pages need: never the phone number or the HMAC */
export type CurrentUser = { id: string; fullName: string; role: Role }

/** Ends the older session of the user. The end time is fixed: using the site does not move it. */
export async function createSession(
  tx: Prisma.TransactionClient,
  userId: string,
  ipAddress: string | null,
  rememberMe: boolean
): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken()
  const createdAt = new Date()
  const expiresAt = new Date(createdAt.getTime() + secondsFor(rememberMe) * 1000)
  await replaceSession(tx, {
    userId,
    tokenHash: hashToken(token),
    ipAddress,
    rememberMe,
    createdAt,
    expiresAt,
  })
  return { token, expiresAt }
}

/** Returns null for an unknown or expired session, and for a deactivated user */
export function validateSession(token: string): Promise<CurrentUser | null> {
  return findSessionUser(db, hashToken(token), new Date())
}

/** When the login of this request ends (exam-taking 2.10). Null: no session */
export async function currentLogin(): Promise<{ endsAt: Date } | null> {
  const token = await readSessionCookie()
  return token ? findSessionEnd(db, hashToken(token), new Date()) : null
}

export function deleteSession(token: string): Promise<void> {
  return deleteSessionByHash(db, hashToken(token))
}

/** With `exceptToken`, the session of the current request stays */
export function deleteUserSessions(
  tx: Prisma.TransactionClient,
  userId: string,
  exceptToken?: string
): Promise<void> {
  return deleteSessionsOfUser(tx, userId, exceptToken && hashToken(exceptToken))
}

export async function readSessionCookie(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value
}

/** Only in a Server Action or an API route, after the transaction with createSession is saved */
export async function setSessionCookie(token: string, rememberMe: boolean): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: secondsFor(rememberMe),
  })
}

/** Only in a Server Action or an API route */
export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(SESSION_COOKIE)
}
