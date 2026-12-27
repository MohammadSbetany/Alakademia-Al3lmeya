/**
 * For every API route that changes data. Next.js checks this only for Server Actions. Browsers send Origin with
 * every PUT and POST, so a request without it does not come from a page of this site.
 */
export function hasOwnOrigin(headers: Headers): boolean {
  const origin = URL.parse(headers.get('origin') ?? '')
  // The proxy of the host puts the address of the site into the first one, as Next.js expects it too
  const host = headers.get('x-forwarded-host') ?? headers.get('host')
  return origin !== null && origin.host !== '' && origin.host === host
}
