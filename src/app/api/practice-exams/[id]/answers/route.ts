import { z } from 'zod'
import { fail } from '@/lib/academics/change'
import { authorizeChange } from '@/lib/academics/server-context'
import { answer, answerTo, forbidden, readInput } from '@/lib/http/save-route'
import { savePractice } from '@/lib/practice/operations'
import { MAX_QUESTIONS } from '@/lib/practice/rules'
import { hasOwnOrigin } from '@/lib/security'

const place = z.int().min(1).max(MAX_QUESTIONS)
const optionKey = z.int().min(1).max(4)
const input = z.strictObject({
  answers: z.array(z.tuple([place, optionKey])).max(MAX_QUESTIONS)
    .refine((all) => new Set(all.map(([one]) => one)).size === all.length),
  submit: z.boolean(),
})

/** Saves answers and submits. A route and not a Server Action, because actions of one page wait for each other */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasOwnOrigin(request.headers)) return forbidden()
  const ctx = await authorizeChange(['STUDENT'])
  if (!ctx) return forbidden()

  const id = z.uuid().safeParse((await params).id)
  if (!id.success) return forbidden() // Like the ID of another student (7.3)
  const body = await readInput(request, input)
  if (!body) return answer(fail('academics.staleData'))
  return answerTo('Saving a practice exam failed:', () => savePractice(ctx, { id: id.data, ...body }))
}
