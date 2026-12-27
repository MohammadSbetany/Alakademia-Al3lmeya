import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { authorizeChange } from '@/lib/academics/server-context'
import { answer, forbidden, isSameOrigin, readInput } from '@/lib/http/save-route'
import { saveAttendance } from '@/lib/lectures'

const status = z.enum(['PRESENT', 'ABSENT']).nullable()
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const input = z.strictObject({
  lecture: z.strictObject({ day: z.iso.date(), start: time, end: time }),
  choices: z.array(z.strictObject({ id: z.uuid(), value: status, seen: z.array(status).min(1).max(3) })).min(1).max(1000)
    .refine((all) => new Set(all.map((c) => c.id)).size === all.length),
  confirmed: z.array(z.string().length(64)).max(1000),
})

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const arrivedAt = new Date() // Before anything that can wait (6.5)
  if (!isSameOrigin(request)) return forbidden()
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return forbidden()
  const id = z.uuid().safeParse((await params).id)
  if (!id.success) return answer(fail(ctx.actor.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden'))
  const parsed = await readInput(request, input)
  if (!parsed) return answer(fail('academics.staleData'))
  return answer(await saveAttendance(ctx, arrivedAt, { ...parsed, lecture: { id: id.data, ...parsed.lecture } }))
}
