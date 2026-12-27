'use server'

import { z } from 'zod'
import {
  addStudents, authorizeChange, changeInput, endMembership, fail, markAddedByMistake, recordYearResult, runAction,
  undoMembership, withdrawYearResult, type AddResult, type Outcome,
} from '@/lib/academics'

const { id, day, reason, confirmed } = changeInput

const newStudents = z.strictObject({
  classId: id,
  studentIds: z.array(id).min(1).max(100),
  offeringIds: z.array(id).max(20),
  startedOn: day,
  confirmed,
})

/** The result names the students who were not added, each one with the reason */
export async function addStudentsAction(raw: unknown): Promise<Outcome<AddResult>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newStudents, raw, addStudents)
}

const ending = z.strictObject({
  membershipId: id,
  kind: z.enum(['LEFT', 'REMOVED']),
  reason,
  endedOn: day,
})

/** "Left" or "removed", with a written reason that only admin can see */
export async function endMembershipAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, ending, raw, endMembership)
}

const oneMembership = z.strictObject({ membershipId: id, confirmed })

export async function markAddedByMistakeAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneMembership, raw, markAddedByMistake)
}

/** The result names the subjects that did not come back, because the class does not have them any more */
export async function undoMembershipAction(raw: unknown): Promise<Outcome<{ gone: string[] }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneMembership, raw, undoMembership)
}

const yearResult = z.strictObject({
  membershipIds: z.array(id).min(1).max(1_000),
  result: z.enum(['PASSED', 'STAYED']),
  confirmed,
})

/** The first result, or another one, for one or several students */
export async function recordYearResultAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, yearResult, raw, recordYearResult)
}

export async function withdrawYearResultAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneMembership, raw, withdrawYearResult)
}
