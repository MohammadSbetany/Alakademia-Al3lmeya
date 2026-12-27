'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { createExam, examInput, halfMoment, publishExam, toSettings, unpublishExam, updateExam } from '@/lib/exams'

const { id, name, confirmed } = changeInput

const newExam = z.strictObject({
  id, offeringId: id, name, type: z.enum(['ADDITIONAL', 'DEMO']), percentage: examInput.share.nullable(),
})

export async function createExamAction(raw: unknown): Promise<Outcome<{ id: string }>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newExam, raw, createExam)
}

const changedExam = z.strictObject({ examId: id, seen: examInput.settings, wanted: examInput.settings, confirmed })

export async function updateExamAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, changedExam, raw, async (ctx, { seen, wanted, ...rest }): Promise<Outcome<null>> =>
    halfMoment(wanted) ?? updateExam(ctx, { ...rest, seen: toSettings(seen), wanted: toSettings(wanted) })
  )
}

const oneExam = z.strictObject({ examId: id })

export async function publishExamAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneExam, raw, publishExam)
}

export async function unpublishExamAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneExam, raw, unpublishExam)
}
