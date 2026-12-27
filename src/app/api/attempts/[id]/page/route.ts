import { z } from 'zod'
import { attemptRoute, type AttemptParams } from '@/lib/exams/attempt-route'
import { openAttempt } from '@/lib/exams/attempts'

const schema = z.strictObject({})

/** The page that asks is now the one that saves. It gets the questions and the saved answers */
export async function POST(request: Request, { params }: AttemptParams) {
  return attemptRoute(request, params, schema, (ctx, { id, arrivedAt }) => openAttempt(ctx, { attemptId: id, arrivedAt }))
}
