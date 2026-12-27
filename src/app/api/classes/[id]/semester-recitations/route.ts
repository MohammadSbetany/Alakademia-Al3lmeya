import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { changeInput } from '@/lib/academics/input'
import { authorizeChange } from '@/lib/academics/server-context'
import { recordRecitations } from '@/lib/grades/recitations'
import { answer, answerTo, forbidden, readInput } from '@/lib/http/save-route'
import { hasOwnOrigin } from '@/lib/security'

const result = z.strictObject({ studentId: z.uuid(), result: z.enum(['PASSED', 'NOT_PASSED']) })
const input = z.strictObject({
  semester: changeInput.semester,
  recitedOn: changeInput.day,
  hizb: z.array(z.int()).max(60),
  results: z.array(result).min(1).max(500).refine((all) => new Set(all.map((r) => r.studentId)).size === all.length),
})

/** Records the semester recitation of several students of one class. A route, so the page keeps its choices without an answer */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return forbidden()

  const id = z.uuid().safeParse((await params).id)
  // Like an ID that does not exist
  if (!id.success) return answer(fail(ctx.actor.role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden'))
  const body = await readInput(request, input)
  if (!body) return answer(fail('academics.staleData'))
  return answerTo('Saving recitations failed:', () => recordRecitations(ctx, { ...body, classId: id.data }))
}
