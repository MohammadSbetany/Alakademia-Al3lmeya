'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { saveIntro } from '@/lib/exams'

const { id } = changeInput
// More and longer than allowed, so that a little too much gets its own message from the operation
const text = z.string().max(10_000)
const question = z.strictObject({
  id: id.nullable(), type: z.enum(['OPEN', 'CHECKBOXES']), text, boxes: z.array(text).max(20), required: z.boolean(),
})
const list = z.strictObject({ examId: id, seen: z.array(id).max(20), questions: z.array(question).max(20) })

/** The questions before the exam: only admin changes them (16.1) */
export async function saveIntroAction(raw: unknown): Promise<Outcome<{ ids: string[] }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, list, raw, saveIntro)
}
