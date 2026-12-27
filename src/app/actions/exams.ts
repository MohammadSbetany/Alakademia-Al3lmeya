'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import {
  cancelExam, createExam, examInput, halfMoment, publishExam, restoreExam, toSettings, unpublishExam, updateExam,
} from '@/lib/exams'
import { introOf, introSources } from '@/lib/exams/intro-copy'

const { id, name, confirmed } = changeInput

const newExam = z.strictObject({
  id, offeringId: id, name, type: z.enum(['ADDITIONAL', 'DEMO']), percentage: examInput.share.nullable(), confirmed,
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
const confirmedExam = z.strictObject({ examId: id, confirmed })

export async function publishExamAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneExam, raw, publishExam)
}

export async function unpublishExamAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, confirmedExam, raw, unpublishExam)
}

export async function cancelExamAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, confirmedExam, raw, cancelExam)
}

export async function restoreExamAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, confirmedExam, raw, restoreExam)
}

const sources = z.strictObject({ examId: id, allSubjects: z.boolean(), page: z.int().positive().max(100_000) })

/** Changes nothing (16.5). The answer is like the one of a change, so the page treats errors the same way */
export async function introSourcesAction(raw: unknown) {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, sources, raw, async (ctx, { examId, allSubjects, page }) => {
    const data = await introSources({ id: ctx.actor.id, role: 'ADMIN' }, examId, allSubjects, page)
    return data ? { success: true as const, data } : fail('academics.staleData')
  }, () => {})
}

export async function introOfAction(raw: unknown) {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneExam, raw, async (ctx, { examId }) => {
    const data = await introOf({ id: ctx.actor.id, role: 'ADMIN' }, examId)
    return data ? { success: true as const, data } : fail('academics.staleData')
  }, () => {})
}
