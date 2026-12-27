'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { MAX_QUESTIONS, pickRandomQuestions } from '@/lib/exams'
import { asForm } from '@/lib/http/as-form'
import { bankPath, readBankView, saveQuestionSearch, type BankRow } from '@/lib/question-bank'
import { convertArabicDigits } from '@/lib/security'

// For the page that adds questions to an exam: admin and the teachers of the offering. It changes nothing in the database

const { id } = changeInput

// A field that is empty counts as 0
const count = z.string().max(10).transform((text) => convertArabicDigits(text).trim()).pipe(z.string().regex(/^\d*$/))
const randomPick = z.strictObject({
  examId: id, includeUsed: z.boolean(), easy: z.string().max(10), medium: z.string().max(10), hard: z.string().max(10),
})

export async function randomQuestionsAction(raw: unknown): Promise<Outcome<{ rows: BankRow[] }>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  const viewer = { id: ctx.actor.id, role: ctx.actor.role as 'ADMIN' | 'TEACHER' }
  return runAction(
    ctx,
    randomPick,
    raw,
    async (_ctx, { examId, includeUsed, easy, medium, hard }): Promise<Outcome<{ rows: BankRow[] }>> => {
      const numbers = [easy, medium, hard].map((text) => count.safeParse(text))
      if (numbers.some((n) => !n.success)) return fail('exams.countRequired')
      const [EASY, MEDIUM, HARD] = numbers.map((n) => Number(n.data))
      if (EASY + MEDIUM + HARD === 0) return fail('exams.countRequired') // 8.4
      if (EASY + MEDIUM + HARD > MAX_QUESTIONS) return fail('exams.tooManyQuestions')
      const found = await pickRandomQuestions(viewer, { examId, includeUsed, counts: { EASY, MEDIUM, HARD } })
      if (!found) return fail('auth.actionForbidden')
      if ('rows' in found) return { success: true, data: found }
      const { available } = found
      return {
        ...fail('exams.notEnough'),
        params: { easy: String(available.EASY), medium: String(available.MEDIUM), hard: String(available.HARD) },
      }
    },
    () => {} // Nothing changed
  )
}

const searchForm = z.object({ examId: id, search: z.string().catch('') })

/** As the search of the bank: the words go into a cookie and not into the address. The page checks the rights */
export async function searchExamQuestionsAction(raw: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN', 'TEACHER'])
  const form = asForm(raw)

  const area = user.role === 'ADMIN' ? 'admin' : 'teacher'
  const fields = Object.fromEntries(form)
  const parsed = searchForm.safeParse(fields)
  if (!parsed.success) redirect(`/${area}/exams`)
  const { examId, search } = parsed.data
  const showAll = form.has('all')
  await saveQuestionSearch(`${area}Exam`, examId, showAll ? '' : search)
  // Only the query part of the address of the bank
  const query = bankPath(area, examId, showAll ? {} : { ...readBankView(fields), hidden: undefined, page: 1 }).split('?')[1]
  redirect(`/${area}/exams/${examId}/questions/add${query ? `?${query}` : ''}`)
}
