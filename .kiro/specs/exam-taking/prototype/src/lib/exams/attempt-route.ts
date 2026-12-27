import { z } from 'zod'
import { fail, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { authorizeChange } from '@/lib/academics/server-context'
import { currentLogin } from '@/lib/auth'
import { answer, forbidden, readInput } from '@/lib/http/save-route'
import { logUnexpectedError } from '@/lib/security'
import { hasOwnOrigin } from '@/lib/security/origin'
import { mayAsk } from './request-limit'

export type Arrived = { id: string; arrivedAt: Date; loginAt: Date | null }

/** The common beginning of the three routes of an attempt */
export async function attemptRoute<S>(
  request: Request, params: Promise<{ id: string }>, schema: z.ZodType<S>,
  work: (ctx: ChangeContext, arrived: Arrived, input: S) => Promise<Outcome<unknown>>
): Promise<Response> {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const input = await readInput(request, schema)
  // After the whole body: nobody can open a request before the deadline and choose the answers later.
  // Before the database: waiting for it costs the student no time
  const arrivedAt = new Date()
  const ctx = await authorizeChange(['STUDENT']) // Without a session: a redirect, which the page understands (6.8)
  if (!ctx || !input) return forbidden()
  if (!mayAsk(ctx.actor.id, arrivedAt.getTime())) return answer(fail('auth.busy'))
  const id = z.uuid().safeParse((await params).id)
  if (!id.success) return answer(fail('auth.forbidden'))
  const login = await currentLogin()
  try {
    return answer(await work(ctx, { id: id.data, arrivedAt, loginAt: login?.startedAt ?? null }, input))
  } catch (error) {
    logUnexpectedError('A request of an exam attempt failed:', error)
    return answer(fail('auth.busy'))
  }
}
