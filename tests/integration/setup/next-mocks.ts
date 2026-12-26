import { ResponseCookies } from 'next/dist/compiled/@edge-runtime/cookies'
import { vi } from 'vitest'

// Next.js gives cookies() only inside a request, so the tests bring their own browser cookies.
// The real class of Next.js writes the Set-Cookie header.
const { jar } = vi.hoisted(() => ({ jar: { headers: new Headers() } }))

vi.mock('next/headers', () => ({ cookies: async () => new ResponseCookies(jar.headers) }))

/** Call it before each test */
export function clearCookies(): void {
  jar.headers = new Headers()
}

export function setCookieHeader(): string | null {
  return jar.headers.get('set-cookie')
}
