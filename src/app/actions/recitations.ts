'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { cancelRecitation, changeRecitation, recordRecitation } from '@/lib/academics/placing'

const { id, day } = changeInput

const result = z.enum(['PASSED', 'NOT_PASSED'])
// The form starts without a result, and the operation returns its message
const values = { result: result.nullish(), recitedOn: day }

/** `id` is made by the form, once for each new entry */
const newEntry = z.strictObject({ id, studentId: id, ...values })

/** The operation lets a teacher record only for the own students */
export async function recordRecitationAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN', 'TEACHER'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newEntry, raw, recordRecitation)
}

// `shown` is what the page showed when it was opened
const changedEntry = z.strictObject({ id, ...values, shown: z.strictObject({ result, recitedOn: day }) })

export async function changeRecitationAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, changedEntry, raw, changeRecitation)
}

const oneEntry = z.strictObject({ id })

export async function cancelRecitationAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneEntry, raw, cancelRecitation)
}
