import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { authorizeChange } from '@/lib/academics/server-context'
import { answer, forbidden, readInput } from '@/lib/http/save-route'
import { MAX_QUESTIONS, savePractice, type PracticeAnswer } from '@/lib/practice'
import { hasOwnOrigin } from '@/lib/security/origin'

const input = z.strictObject({
  answers: z.array(z.tuple([z.int().min(1).max(MAX_QUESTIONS), z.int().min(1).max(4)])).max(MAX_QUESTIONS)
    .refine((all) => new Set(all.map((a) => a[0])).size === all.length),
  submit: z.boolean(),
})

/** A route and not a Server Action: Server Actions of a page wait for each other, so one lost request would stop all later ones */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['STUDENT'])
  if (!ctx) return forbidden()
  const id = z.uuid().safeParse((await params).id)
  if (!id.success) return forbidden() // The same answer as for the ID of another student (7.3)
  const parsed = await readInput(request, input)
  if (!parsed) return answer(fail('academics.staleData'))
  return answer(await savePractice(ctx, { id: id.data, submit: parsed.submit, answers: parsed.answers as PracticeAnswer[] }))
}
