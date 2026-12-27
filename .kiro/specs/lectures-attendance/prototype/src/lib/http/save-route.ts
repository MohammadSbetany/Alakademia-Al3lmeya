import type { z } from 'zod'
import { fail, type Outcome } from '@/lib/academics/change'

const MAX_BYTES = 256 * 1024

/** Next.js checks this for Server Actions only. A browser always sends Origin with a POST request */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  return origin !== null && URL.canParse(origin) && new URL(origin).host === host
}

export async function readInput<T>(request: Request, schema: z.ZodType<T>): Promise<T | null> {
  if (request.headers.get('content-type') !== 'application/json') return null
  const length = request.headers.get('content-length') // Missing: a stream without a known size
  if (length === null || !(Number(length) <= MAX_BYTES)) return null
  const parsed = schema.safeParse(await request.json().catch(() => null))
  return parsed.success ? parsed.data : null
}

export const answer = (outcome: Outcome<unknown>) => Response.json(outcome, {
  status: !outcome.success && 'error' in outcome && outcome.error === 'auth.actionForbidden' ? 403 : 200,
  headers: { 'Cache-Control': 'no-store' },
})
export const forbidden = () => answer(fail('auth.actionForbidden'))
