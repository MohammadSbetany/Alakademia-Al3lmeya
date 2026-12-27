'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import {
  bankPath, createQuestion, editQuestion, readBankView, saveQuestionSearch, setHidden, type SaveOutcome,
} from '@/lib/question-bank'

const { id } = changeInput

// Longer than allowed, so that a text that is a little too long gets its own message from the operation
const text = z.string().max(10_000)
const content = z.strictObject({
  text,
  options: z.array(text).length(4),
  correct: z.literal([0, 1, 2, 3]).nullable(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
})
const addAnyway = z.boolean()

const newQuestion = z.strictObject({ id, subjectId: id, content, addAnyway })

export async function createQuestionAction(raw: unknown): Promise<SaveOutcome<{ id: string }>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newQuestion, raw, createQuestion)
}

const changedQuestion = z.strictObject({ id, seenVersion: z.int().positive(), content, addAnyway })

export async function editQuestionAction(raw: unknown): Promise<SaveOutcome<{ version: number }>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, changedQuestion, raw, editQuestion)
}

const hiddenQuestion = z.strictObject({ id, hidden: z.boolean() })

export async function setHiddenAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, hiddenQuestion, raw, setHidden)
}

// A field that is missing, or that is a file, counts as empty
// Without a real ID, the page answers "not found"
const searchForm = z.object({ subjectId: id.catch('unknown'), search: z.string().catch('') })

/** The words are parts of questions, so they go into a cookie and not into the address. The page checks the rights */
export async function searchQuestionsAction(form: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN', 'TEACHER'])

  const area = user.role === 'ADMIN' ? 'admin' : 'teacher'
  const fields = Object.fromEntries(form)
  const { subjectId, search } = searchForm.parse(fields)
  const showAll = form.has('all')
  await saveQuestionSearch(area, subjectId, showAll ? '' : search)
  // A new search starts on the first page
  redirect(bankPath(area, subjectId, showAll ? {} : { ...readBankView(fields), page: 1 }))
}
