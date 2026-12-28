'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome, type UserContext } from '@/lib/academics'
import { oneState } from '@/lib/db/one-state'
import { yearOutcome, type YearOutcome } from '@/lib/db/queries/year-outcome'
import { ACTIVITIES } from '@/lib/grades'
import { fillWithZero, MAX_OFFERINGS, MAX_STUDENTS, releaseGrades } from '@/lib/grades/operations'
import { logUnexpectedError } from '@/lib/security'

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

export type Released = { released: number; year: YearOutcome | null }

export async function releaseGradesAction(raw: unknown): Promise<Outcome<Released>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, release, raw, releaseWithOutcome)
}

/** The year results and moves are saved when releaseGrades() answers, so the page can say what happened (10.13) */
async function releaseWithOutcome(ctx: UserContext, input: z.output<typeof release>): Promise<Outcome<Released>> {
  const since = ctx.clock()
  const outcome = await releaseGrades(ctx, input)
  if (!outcome.success) return outcome
  const { released } = outcome.data
  if (released === 0) return { success: true, data: { released, year: null } } // Sent twice
  const ids = input.offerings.flatMap(({ ready }) => ready)
  try {
    return { success: true, data: { released, year: await oneState((tx) => yearOutcome(tx, ids, since, ctx.clock())) } }
  } catch (error) {
    // The release is saved, so its answer stays a success. The lists show the same students
    logUnexpectedError('The summary of a release failed:', error)
    return { success: true, data: { released, year: null } }
  }
}

export async function fillWithZeroAction(raw: unknown): Promise<Outcome<{ students: number }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, zero, raw, fillWithZero)
}
