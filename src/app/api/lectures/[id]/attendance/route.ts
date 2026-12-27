import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { authorizeChange } from '@/lib/academics/server-context'
import { answer, answerTo, forbidden, readInput } from '@/lib/http/save-route'
import { saveAttendance, timeInput } from '@/lib/lectures'
import { hasOwnOrigin } from '@/lib/security'

const status = z.enum(['PRESENT', 'ABSENT']).nullable()
const choice = z.strictObject({ id: z.uuid(), value: status, seen: z.array(status).min(1).max(3) })
const input = z.strictObject({
  lecture: z.strictObject({ day: z.iso.date(), start: timeInput, end: timeInput }),
  choices: z.array(choice).min(1).max(1000).refine((all) => new Set(all.map(({ id }) => id)).size === all.length),
  confirmed: z.array(z.string().length(64)).max(1000),
})

/** Saves the attendance of one lecture. A route and not a Server Action, because actions of one page wait for each other */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const arrivedAt = new Date() // Before anything that can wait (6.5)
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return forbidden()

  const id = z.uuid().safeParse((await params).id)
  // Like an ID that does not exist
  if (!id.success) return answer(fail(ctx.actor.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden'))
  const body = await readInput(request, input)
  if (!body) return answer(fail('academics.staleData'))
  return answerTo('Saving attendance failed:', () =>
    saveAttendance(ctx, arrivedAt, { ...body, lecture: { id: id.data, ...body.lecture } }))
}
