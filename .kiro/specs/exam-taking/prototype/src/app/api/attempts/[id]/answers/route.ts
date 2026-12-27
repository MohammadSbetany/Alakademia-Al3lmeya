import { z } from 'zod'
import { attemptRoute } from '@/lib/exams/attempt-route'
import { saveAnswers } from '@/lib/exams/attempts'

const number = z.int().min(1).max(1_000_000)
const schema = z.strictObject({
  page: number, tag: z.string().max(16), submit: z.boolean(),
  choices: z.array(z.tuple([z.uuid(), z.int().min(1).max(4), number, number])).max(200),
})

export const PUT = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  attemptRoute(request, params, schema, (ctx, { id, arrivedAt }, input) => saveAnswers(ctx, { attemptId: id, arrivedAt, ...input }))
