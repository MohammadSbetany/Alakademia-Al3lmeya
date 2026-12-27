'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { saveAttemptSearch } from '@/lib/accounts/search-cookie'
import { requireAuth, requireRole } from '@/lib/auth'
import {
  attemptListPath, cancelExam, createExam, examInput, halfMoment, publishExam, restoreExam, toSettings, unpublishExam, updateExam,
} from '@/lib/exams'
import { introOf, introSources } from '@/lib/exams/intro-copy'
import { asForm } from '@/lib/http/as-form'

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

// A field that is missing, or that is a file, counts as empty. Without a real ID, the page refuses
const attemptSearch = z.object({ examId: id.catch('unknown'), search: z.string().catch('') })

/** The text is the name of a student, so it goes into a cookie and not into the address. The page checks the rights */
export async function searchAttemptsAction(raw: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN', 'TEACHER'])
  const form = asForm(raw)

  const area = user.role === 'ADMIN' ? 'admin' : 'teacher'
  const fields = Object.fromEntries(form)
  const { examId, search } = attemptSearch.parse(fields)
  await saveAttemptSearch(area, examId, search)
  // A new search starts on the first page
  redirect(attemptListPath(area, examId, { ...fields, page: undefined }))
}
