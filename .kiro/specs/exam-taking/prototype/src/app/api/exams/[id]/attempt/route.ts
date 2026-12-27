import { z } from 'zod'
import { attemptRoute } from '@/lib/exams/attempt-route'
import { startAttempt } from '@/lib/exams/attempts'

const schema = z.strictObject({
  intro: z.array(z.strictObject({
    id: z.uuid(), text: z.string().max(10_000).nullable(), boxes: z.array(z.int().min(0).max(9)).max(10),
  })).max(10),
})

export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  attemptRoute(request, params, schema, (ctx, { id, ...arrived }, { intro }) => startAttempt(ctx, { examId: id, intro, ...arrived }))
