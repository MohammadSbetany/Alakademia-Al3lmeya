'use server'

import { z } from 'zod'
import { fail, type Outcome } from '@/lib/academics/change'
import { authorizeChange, runAction } from '@/lib/academics/server-context'
import { env } from '@/lib/config/env'
import { createPractice, type Created } from '@/lib/practice/create'
import { MAX_QUESTIONS, MIN_QUESTIONS } from '@/lib/practice/rules'
import { convertArabicDigits } from '@/lib/security'

const newPractice = z.strictObject({
  id: z.uuid(), // From the form, so sending it twice creates one
  subjectId: z.uuid(),
  count: z.string().max(100), // As the student wrote it
  ends: z.uuid().nullable(),
})

/** A whole number in the digits of any keyboard. Null: not from 5 to 30 (1.4) */
function readCount(text: string): number | null {
  const digits = convertArabicDigits(text).trim()
  const count = /^\d{1,2}$/.test(digits) ? Number(digits) : 0
  return count >= MIN_QUESTIONS && count <= MAX_QUESTIONS ? count : null
}

/** The page asks when the answer has `ask`, and then sends the same again with this count or with `ends` */
export async function createPracticeAction(raw: unknown): Promise<Outcome<Created>> {
  const ctx = await authorizeChange(['STUDENT'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newPractice, raw, async (student, { count: text, ...input }): Promise<Outcome<Created>> => {
    const count = readCount(text)
    if (count === null) return fail('practice.countInvalid', 'count')
    return createPractice(student, env.PRACTICE_EXAMS_PER_DAY, { ...input, count })
  }, () => {}) // The page opens the new practice exam, or asks
}
