'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { ACTIVITIES } from '@/lib/grades'
import { fillWithZero, MAX_OFFERINGS, MAX_STUDENTS, releaseGrades } from '@/lib/grades/operations'

const { id, confirmed } = changeInput

/** `ready`: what the page showed. Empty lists are allowed: the operation then answers that nothing is complete (6.7) */
const release = z.strictObject({
  offerings: z.array(z.strictObject({ offeringId: id, ready: z.array(id).max(MAX_STUDENTS) })).max(MAX_OFFERINGS),
  confirmed,
})

const parts = z.array(z.union([z.literal(ACTIVITIES), id])).min(1).max(100)
/** W49: a student whose exam results are out sees the 0 at once */
const zero = z.strictObject({
  offeringId: id,
  missing: z.record(id, parts).refine((all) => Object.keys(all).length <= MAX_STUDENTS),
  confirmed,
})

export async function releaseGradesAction(raw: unknown): Promise<Outcome<{ released: number }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, release, raw, releaseGrades)
}

export async function fillWithZeroAction(raw: unknown): Promise<Outcome<{ students: number }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, zero, raw, fillWithZero)
}
