/** For API routes that change data. Next.js checks this only for Server Actions. Every browser sends Origin with PUT and POST */
export function hasOwnOrigin(headers: Headers): boolean {
  const origin = headers.get('origin')
  return origin !== null && URL.parse(origin)?.host === (headers.get('x-forwarded-host') ?? headers.get('host'))
}
