import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'

const isDevelopment = process.env.NODE_ENV === 'development'

// What a page may load. Another origin, for example the storage of the book files, goes only into
// the directive that needs it: connect-src for fetch, frame-src for a PDF inside a page.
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

/** Only adds headers. Permissions are checked in every page, action and route, never here. */
export function proxy(request: NextRequest) {
  const policy = contentSecurityPolicy(randomBytes(16).toString('base64'))
  // Next.js reads the nonce from the request, and adds it to its own scripts
  const headers = new Headers(request.headers)
  headers.set('Content-Security-Policy', policy)

  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', policy)
  // The default for API routes. Pages send their own value, which also has no-store.
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = {
  // Everything except built files, fonts and images of the site. Also prefetches: they must not give a page without a policy.
  matcher: '/((?!_next/static/|fonts/|images/).*)',
}
