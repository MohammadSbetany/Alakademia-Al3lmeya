'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { mayAsk } from '@/lib/exams/request-limit'
import { requestMakeup } from '@/lib/exams/request-makeup' // Not the index: see the note in that file

// The only action of a student in spec 6. Longer than allowed, so a reason that is a little too long gets its own message
const newRequest = z.strictObject({ examId: changeInput.id, reason: z.string().max(10_000) })

export async function requestMakeupAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['STUDENT'])
  if (!ctx) return fail('auth.actionForbidden')
  // Every change holds the row of its user. Without a limit, a flood would keep admin from deactivating this student
  if (!mayAsk(ctx.actor.id, Date.now())) return fail('auth.busy')
  return runAction(ctx, newRequest, raw, requestMakeup)
}
