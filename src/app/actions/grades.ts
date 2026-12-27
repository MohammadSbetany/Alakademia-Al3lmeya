'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { tryAgain, type Stopped } from '@/lib/grades/automatic'

const { id, confirmed } = changeInput

// The form always sends `confirmed`. There is nothing to confirm here, so it is not used
const student = z.strictObject({ studentId: id, confirmed: confirmed.optional() })

/** The year result and the move of one student again. The data is why the student still waits, or null */
export async function tryAgainAction(raw: unknown): Promise<Outcome<Stopped | null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, student, raw, tryAgain)
}
