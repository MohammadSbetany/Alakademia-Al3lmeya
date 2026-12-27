'use server'

import { z } from 'zod'
import { authorizeChange, changeInput, fail, runAction, type Outcome } from '@/lib/academics'
import { ACTIVITIES } from '@/lib/grades'
import { tryAgain, type Stopped } from '@/lib/grades/automatic'
import { changePassMark, changePercentages, decideResult, endRelease, saveAdminGrade } from '@/lib/grades/operations'

const { id, confirmed } = changeInput

/** As typed. The operation has the message for a text that is no number */
const number = z.string().max(10)

const exams = z.record(id, number).refine((all) => Object.keys(all).length <= 100)
const shares = z.strictObject({ activities: number, exams })
/** `seen` is what the page showed */
const percentages = z.strictObject({ offeringId: id, seen: shares, wanted: shares, confirmed })

/** `seen` and `seenResult`: `entry` and `result` of the page. An empty value removes the grade */
const adminGrade = z.strictObject({
  enrollmentId: id, part: z.union([z.literal(ACTIVITIES), id]), seen: z.string().max(30), seenResult: z.string().max(200).nullable(), value: number, confirmed,
})
/** `seen` is the pass mark that the page showed */
const passMark = z.strictObject({ academicYearId: id, seen: z.number().int().min(1).max(100), passMark: number, confirmed })
const releases = z.strictObject({ enrollmentIds: z.array(id).min(1).max(1000), confirmed })
/** `result` is the `key` of the list */
const decision = z.strictObject({ enrollmentId: id, examId: id, use: z.boolean(), result: z.string().max(200), confirmed })

export async function changePercentagesAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, percentages, raw, changePercentages)
}

export async function changePassMarkAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, passMark, raw, changePassMark)
}

export async function saveAdminGradeAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, adminGrade, raw, saveAdminGrade)
}

export async function endReleaseAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, releases, raw, endRelease)
}

export async function decideResultAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, decision, raw, decideResult)
}

// The form always sends `confirmed`. There is nothing to confirm here, so it is not used
const student = z.strictObject({ studentId: id, confirmed: confirmed.optional() })

/** The year result and the move of one student again. The data is why the student still waits, or null */
export async function tryAgainAction(raw: unknown): Promise<Outcome<Stopped | null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, student, raw, tryAgain)
}
