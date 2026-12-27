import { z } from 'zod'
import { attemptRoute } from '@/lib/exams/attempt-route'
import { openAttempt } from '@/lib/exams/attempts'

export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  attemptRoute(request, params, z.strictObject({}), (ctx, { id, ...arrived }) => openAttempt(ctx, { attemptId: id, ...arrived }))
