import type { z } from 'zod'
import { fail, type Outcome } from '@/lib/academics/change'
import { logUnexpectedError } from '@/lib/security'

const MAX_BYTES = 256 * 1024

/** The input of a request with JSON. Null: another type, too large, broken, or not as the schema wants it */
export async function readInput<T>(request: Request, schema: z.ZodType<T>): Promise<T | null> {
  // An HTML form of another site cannot send this type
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

/** Runs the operation. After an unexpected error the page must not think that it knows the result, so there is no JSON */
export async function answerTo(failure: string, operation: () => Promise<Outcome<unknown>>): Promise<Response> {
  try {
    return answer(await operation())
  } catch (error) {
    logUnexpectedError(failure, error)
    return new Response(null, { status: 500 })
  }
}
