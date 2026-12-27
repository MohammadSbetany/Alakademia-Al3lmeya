import { z } from 'zod'
import { fail, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { authorizeChange } from '@/lib/academics/server-context'
import { answer, forbidden, readInput } from '@/lib/http/save-route'
import { hasOwnOrigin, logUnexpectedError } from '@/lib/security'
import { mayAsk } from './request-limit'

export type AttemptParams = { params: Promise<{ id: string }> }
type Arrived = { id: string; arrivedAt: Date }

/**
 * The common beginning of the three routes of an attempt: origin, login, role, limit and ID.
 * The permission scan accepts a route only when it does nothing before this call.
 */
export async function attemptRoute<S>(
  request: Request,
  params: AttemptParams['params'],
  schema: z.ZodType<S>,
  work: (ctx: ChangeContext, arrived: Arrived, input: S) => Promise<Outcome<unknown>>
): Promise<Response> {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const input = await readInput(request, schema)
  // After the whole body: nobody can open a request before the deadline and choose the answers later.
  // Before the database: waiting for it costs the student no time (3.2)
  const arrivedAt = new Date()
  const ctx = await authorizeChange(['STUDENT']) // Without a session a redirect, which the page understands (6.8)
  if (!ctx) return forbidden()
  if (!mayAsk(ctx.actor.id, arrivedAt.getTime())) return answer(fail('auth.busy')) // 5.8
  if (!input) return forbidden()
  const id = z.uuid().safeParse((await params).id)
  if (!id.success) return answer(fail('auth.forbidden')) // Like an ID that does not exist (14.3)
  try {
    return answer(await work(ctx, { id: id.data, arrivedAt }, input))
  } catch (error) {
    // Nothing was saved, or the same request again finds what was saved
    logUnexpectedError('A request of an exam attempt failed:', error)
    return answer(fail('auth.busy'))
  }
}
