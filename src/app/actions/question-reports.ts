'use server'

import { z } from 'zod'
import { fail, type Outcome } from '@/lib/academics/change'
import { authorizeChange, runAction } from '@/lib/academics/server-context'
import { reportQuestion, setReportsClosed } from '@/lib/practice/reports'
import { MAX_QUESTIONS } from '@/lib/practice/rules'

const newReport = z.strictObject({
  practiceExamId: z.uuid(),
  place: z.int().min(1).max(MAX_QUESTIONS),
  text: z.string().max(10_000), // The operation counts 500 characters, and has a text for it
})

export async function reportQuestionAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['STUDENT'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newReport, raw, reportQuestion)
}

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
