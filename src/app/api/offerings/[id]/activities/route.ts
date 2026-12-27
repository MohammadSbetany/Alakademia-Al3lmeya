import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { changeInput } from '@/lib/academics/input'
import { authorizeChange } from '@/lib/academics/server-context'
import { saveActivities } from '@/lib/grades/activities'
import { answer, answerTo, forbidden, readInput } from '@/lib/http/save-route'
import { hasOwnOrigin } from '@/lib/security'

const number = z.string().max(10)
/** The exact grade as a fraction, or null for no grade (activitiesField()) */
const key = z.string().max(40).regex(/^\d+\/\d+$/).nullable()
const grade = z.strictObject({ id: changeInput.id, value: number, seen: z.array(key).min(1).max(3) })
const input = z.strictObject({
  percentage: number,
  grades: z.array(grade).min(1).max(500).refine((all) => new Set(all.map(({ id }) => id)).size === all.length),
})

/** Saves the activities grades of one offering. A route, so the page keeps its typed values without an answer */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return forbidden()

  const id = changeInput.id.safeParse((await params).id)
  // Like an ID that does not exist
  if (!id.success) return answer(fail(ctx.actor.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden'))
  const body = await readInput(request, input)
  if (!body) return answer(fail('academics.staleData'))
  return answerTo('Saving activities grades failed:', () => saveActivities(ctx, { ...body, offeringId: id.data }))
}
