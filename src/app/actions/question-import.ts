'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { hideImport, importQuestions } from '@/lib/question-import'

const { id } = changeInput

const selection = z.strictObject({ previewId: id, changed: z.array(z.int().min(1).max(5_000)).max(5_000) })

/** The page shows the numbers of the answer, and then leaves the preview, which is gone */
export async function importQuestionsAction(raw: unknown): Promise<Outcome<{ imported: number; skipped: number }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, selection, raw, importQuestions, () => {})
}

const oneImport = z.strictObject({ importId: id })

export async function hideImportAction(raw: unknown): Promise<Outcome<{ hidden: number }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneImport, raw, hideImport)
}
