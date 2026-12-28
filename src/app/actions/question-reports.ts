'use server'

import { z } from 'zod'
import { authorizeChange, fail, runAction, type Outcome } from '@/lib/academics'
import { setReportsClosed } from '@/lib/practice/reports'

const closing = z.strictObject({
  questionId: z.uuid(),
  reportIds: z.array(z.uuid()).min(1).max(1000).refine((ids) => new Set(ids).size === ids.length),
  closed: z.boolean(),
})

/** Closes the reports that admin saw, or opens closed ones again */
export async function setReportsClosedAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, closing, raw, setReportsClosed)
}
