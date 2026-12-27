/**
 * For API routes that change data: Next.js checks the origin only for Server Actions.
 * A browser always sends Origin with POST and PUT, so a missing one is refused.
 */
export function hasOwnOrigin(headers: Headers): boolean {
  const origin = headers.get('origin')
  const host = headers.get('x-forwarded-host') ?? headers.get('host')
  return origin !== null && URL.parse(origin)?.host === host
}
