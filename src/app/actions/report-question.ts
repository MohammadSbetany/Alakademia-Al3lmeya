'use server'

import { z } from 'zod'
import { authorizeChange, fail, runAction, type Outcome } from '@/lib/academics'
import { reportExamQuestion, reportQuestion } from '@/lib/practice/report-question'
import { MAX_QUESTIONS } from '@/lib/practice/rules'

const text = z.string().max(10_000) // The operation counts 500 characters, and has a text for it
const newReport = z.strictObject({ practiceExamId: z.uuid(), place: z.int().min(1).max(MAX_QUESTIONS), text })
const newExamReport = z.strictObject({ examId: z.uuid(), questionId: z.uuid(), text })

export async function reportQuestionAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['STUDENT'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newReport, raw, reportQuestion)
}

/** From the result of an exam */
export async function reportExamQuestionAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['STUDENT'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newExamReport, raw, reportExamQuestion)
}
