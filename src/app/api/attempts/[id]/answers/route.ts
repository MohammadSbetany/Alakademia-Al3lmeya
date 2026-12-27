import { z } from 'zod'
import { attemptRoute, type AttemptParams } from '@/lib/exams/attempt-route'
import { saveAnswers } from '@/lib/exams/attempts'

const count = z.int().min(1).max(1_000_000)
const schema = z.strictObject({
  page: count,
  tag: z.string().max(16),
  submit: z.boolean(),
  choices: z.array(z.tuple([z.uuid(), z.int().min(1).max(4), count, count])).max(200),
})

/** Saves the choices, and with `submit` ends the attempt. Without choices it only asks for changes */
export async function PUT(request: Request, { params }: AttemptParams) {
  return attemptRoute(request, params, schema, (ctx, { id, arrivedAt }, input) =>
    saveAnswers(ctx, { attemptId: id, arrivedAt, ...input }))
}
