import { ResponseCookies } from 'next/dist/compiled/@edge-runtime/cookies'
import { vi } from 'vitest'

// Next.js gives cookies() only inside a request, so the tests bring their own browser cookies.
// The real class of Next.js writes the Set-Cookie header.
const { jar, request } = vi.hoisted(() => ({
  jar: { headers: new Headers() },
  request: { headers: new Headers() },
}))

vi.mock('next/headers', () => ({
  cookies: async () => new ResponseCookies(jar.headers),
  headers: async () => request.headers,
}))

// It works only inside a request too
vi.mock('next/cache', () => ({ refresh: vi.fn() }))

// Pages are rendered without the router of the browser. Everything else, such as redirect(), is real.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn() }),
}))

/** Call it before each test */
export function clearCookies(): void {
  jar.headers = new Headers()
}

/** The headers of the next requests, for example the IP address */
export function setRequestHeaders(headers: Record<string, string>): void {
  request.headers = new Headers(headers)
}

export function setCookieHeader(): string | null {
  return jar.headers.get('set-cookie')
}

/** Runs a page or an action, and returns where it redirects to, or null. The real redirect() throws. */
export async function redirectOf(run: () => unknown): Promise<string | null> {
  try {
    await run()
    return null
  } catch (error) {
    const [name, , path] = String((error as { digest?: string }).digest).split(';')
    if (name !== 'NEXT_REDIRECT') throw error
    return path
  }
}
