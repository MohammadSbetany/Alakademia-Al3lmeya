import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { env } from '@/lib/config/env'
import {
  busyAnswer, countRequest, getIpNetwork, getTrustedIpAddress, hasOwnOrigin, isOwnToken, logOnceAMinute, MINUTE, secondsLeft,
  SESSION_COOKIE, tokenKey,
} from '@/lib/security'

const isDevelopment = process.env.NODE_ENV === 'development'

// What a page may load. Another origin goes only into the directive that needs it, for example connect-src for fetch.
// The books need none: their pages and the files of pdfjs come from the site itself.
function contentSecurityPolicy(nonce: string): string {
  // Only in development: React needs eval, and the styles of the development tools have no nonce
  const scriptExtra = isDevelopment ? " 'unsafe-eval'" : ''
  const style = isDevelopment ? "'unsafe-inline'" : `'nonce-${nonce}'`
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${scriptExtra}`,
    `style-src 'self' ${style}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

// The browser loads the first three by itself, and the host asks the last one whether the site runs
const NOT_COUNTED = ['/icon.svg', '/apple-icon.png', '/manifest.webmanifest', '/api/health']
// The requests of a running exam (exam-taking 5.8)
const EXAM = /^\/api\/(attempts\/|exams\/[^/]+\/attempt\/?$)/
const EXAM_PER_MINUTE = 240
const TEN_SECONDS = 10_000
const SESSION_PER_TEN_SECONDS = 120

/** The path, or nothing when the Host header has other signs: Next.js builds the address from it, so it could hide the path */
const pathOf = (request: NextRequest) =>
  /^[\w.:[\]-]+$/.test(request.headers.get('host') ?? '') ? request.nextUrl.pathname : ''

/**
 * One limit for all requests, before any work. The mark in the token decides only who is counted.
 * Returns the length of the window that is full, or null when the request is answered
 */
function fullWindow(request: NextRequest, now: number): number | null {
  const path = pathOf(request)
  if (NOT_COUNTED.includes(path) && ['GET', 'HEAD'].includes(request.method)) return null

  const token = request.cookies.get(SESSION_COOKIE)?.value
  if (!isOwnToken(token)) {
    const ip = getTrustedIpAddress(request.headers)
    // Without an address nobody is refused: one counter for all would lock out everyone
    return ip === null || countRequest(`ip:${getIpNetwork(ip)}`, env.LIMIT_VISITORS_PER_MINUTE, now) ? null : MINUTE
  }

  const key = tokenKey(token)
  if (EXAM.test(path)) return countRequest(`exam:${key}`, EXAM_PER_MINUTE, now) ? null : MINUTE

  // Pages loaded in advance stop at half, so a click still works. Next.js shows this header only with skipProxyUrlNormalize
  const part = request.headers.has('next-router-prefetch') ? 0.5 : 1
  if (!countRequest(key, SESSION_PER_TEN_SECONDS * part, now, TEN_SECONDS)) return TEN_SECONDS
  return countRequest(key, env.LIMIT_SESSION_PER_MINUTE * part, now) ? null : MINUTE
}

/**
 * Next.js refuses these too, but as an error of the server. Without an Origin header it is another program and not a form
 * of another site, so Next.js lets it through. The routes under /api check the header themselves
 */
const isForeignForm = (request: NextRequest) =>
  request.method === 'POST' && !pathOf(request).startsWith('/api/')
  && request.headers.has('origin') && !hasOwnOrigin(request.headers)

/** Limits the number of requests, refuses the forms of other sites and adds headers. Permissions are checked in every page, action and route, never here. */
export function proxy(request: NextRequest) {
  const policy = contentSecurityPolicy(randomBytes(16).toString('base64'))
  const now = Date.now()
  const full = fullWindow(request, now)
  if (full !== null) {
    const busy = busyAnswer(request.headers, secondsLeft(now, full))
    busy.headers.set('Content-Security-Policy', policy)
    return busy
  }
  if (isForeignForm(request)) {
    // One line, because a wrong Host header of the server in front would refuse every login
    logOnceAMinute('A form was refused: its Origin header is not the address of the site')
    return new NextResponse('Forbidden', { status: 403, headers: { 'Content-Security-Policy': policy, 'Cache-Control': 'no-store' } })
  }

  // Next.js reads the nonce from the request, and adds it to its own scripts
  const headers = new Headers(request.headers)
  headers.set('Content-Security-Policy', policy)

  // Pages answer a wrong role or ID with a redirect to /403. A page cannot set its own status, so it comes from here
  const isForbiddenPage = pathOf(request) === '/403' && ['GET', 'HEAD'].includes(request.method)
  const response = NextResponse.next({ request: { headers }, ...(isForbiddenPage && { status: 403 }) })
  response.headers.set('Content-Security-Policy', policy)
  // The default for API routes. Pages send their own value, which also has no-store.
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = {
  // Everything except built files, and the fonts, images and pdfjs files of the site. Also prefetches: they must not give a page without a policy.
  matcher: '/((?!_next/static/|fonts/|images/|pdfjs/).*)',
}
