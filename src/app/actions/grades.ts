'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { changePercentages } from '@/lib/grades/operations'

const { id, confirmed } = changeInput

/** As typed. The operation has the message for a text that is no number */
const number = z.string().max(10)

const exams = z.record(id, number).refine((all) => Object.keys(all).length <= 100)
const shares = z.strictObject({ activities: number, exams })
/** `seen` is what the page showed */
const percentages = z.strictObject({ offeringId: id, seen: shares, wanted: shares, confirmed })

export async function changePercentagesAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, percentages, raw, changePercentages)
}
