'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, transferStudent, type Outcome } from '@/lib/academics'

const { id, day, confirmed } = changeInput

const transfer = z.strictObject({
  membershipId: id,
  classId: id,
  offeringIds: z.array(id).max(20),
  date: day,
  confirmed,
})

/** `membershipId` is the open main membership of the old class. The result has the new one */
export async function transferStudentAction(raw: unknown): Promise<Outcome<{ membershipId: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, transfer, raw, transferStudent)
}
