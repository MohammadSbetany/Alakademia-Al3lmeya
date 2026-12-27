import { z } from 'zod'
import { attemptRoute, type AttemptParams } from '@/lib/exams/attempt-route'
import { startAttempt } from '@/lib/exams/attempts'

const introAnswer = z.strictObject({
  id: z.uuid(),
  text: z.string().max(10_000).nullable(), // The message about 1,000 characters comes from checkIntroAnswers()
  boxes: z.array(z.int().min(0).max(9)).max(10),
})
const schema = z.strictObject({ intro: z.array(introAnswer).max(10) })

/** Starts the exam with this ID, or its makeup exam. The three routes of an attempt are no Server Actions, because actions of one page wait for each other */
export async function POST(request: Request, { params }: AttemptParams) {
  return attemptRoute(request, params, schema, (ctx, { id, arrivedAt }, { intro }) =>
    startAttempt(ctx, { examId: id, arrivedAt, intro }))
}
