import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { env } from '@/lib/config/env'

/** Here, so that the proxy knows it without the code of the database */
export const SESSION_COOKIE = 'session'
const HALF = 32

// Another key than the one of the ID numbers, made from the same secret
const mark = (random: string) =>
  createHmac('sha256', createHmac('sha256', env.HMAC_SECRET).update('session token').digest())
    .update(random)
    .digest('hex')
    .slice(0, HALF)

/** 128 random bits and a mark, as 64 hex characters */
export function newToken(): string {
  const random = randomBytes(16).toString('hex')
  return random + mark(random)
}

/**
 * True: this site made the token. It says nothing about whether the session still exists, so it only decides
 * for whom the request limit counts. The permission always comes from requireAuth()
 */
export function isOwnToken(token: string | undefined): token is string {
  return (
    token !== undefined &&
    /^[0-9a-f]{64}$/.test(token) &&
    timingSafeEqual(Buffer.from(token.slice(HALF)), Buffer.from(mark(token.slice(0, HALF))))
  )
}

/** The name of a session in the memory of the request limit: never the token itself */
export const tokenKey = (token: string): string => `session:${createHash('sha256').update(token).digest('base64')}`
