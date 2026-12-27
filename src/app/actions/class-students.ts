'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import {
  addStudents, authorizeChange, changeInput, endMembership, fail, runAction,
  type AddResult, type Outcome,
} from '@/lib/academics'
import { markAddedByMistake, recordYearResult, undoMembership, withdrawYearResult } from '@/lib/academics/placing'
import { saveClassSearch, saveStudentSearch } from '@/lib/accounts'
import { requireAuth, requireRole } from '@/lib/auth'
import { asForm } from '@/lib/http/as-form'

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
// `undoes`: the action that the page showed. An old page must not undo a newer one, or the leaving below a mark
const undone = oneMembership.extend({ undoes: id })

export async function markAddedByMistakeAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneMembership, raw, markAddedByMistake)
}

/** The result names the subjects that did not come back, because the class does not have them any more */
export async function undoMembershipAction(raw: unknown): Promise<Outcome<{ gone: string[] }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, undone, raw, undoMembership)
}

// A field that is missing, or that is a file, counts as empty
const searchForm = z.object({
  classId: id.catch('unknown'),
  search: z.string().catch(''),
  list: z.string().optional().catch(undefined),
  // The page of results that is open
  page: z.coerce.number().catch(1),
})

/** A search for students to add, or with `list` among the students of a class. It can be a phone number */
export async function searchStudentsAction(raw: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const form = asForm(raw)

  const { classId, search, list, page } = searchForm.parse(Object.fromEntries(form))
  const save = list ? saveClassSearch : saveStudentSearch
  await save(classId, form.has('all') ? '' : search)
  // A new search starts on the first page. There, the new cookie alone renders the page again, and the
  // students who are chosen stay chosen: a redirect would empty the form
  if (page > 1) redirect(list ? `/admin/classes/${classId}` : `/admin/classes/${classId}/students/add`)
}

const result = z.enum(['PASSED', 'STAYED'])
// `shown` is the result that the page showed. Null: none
const yearResult = z.strictObject({
  memberships: z.array(z.strictObject({ id, shown: result.nullable() })).min(1).max(1_000),
  result,
  confirmed,
})

/** The first result, or another one, for one or several students */
export async function recordYearResultAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, yearResult, raw, recordYearResult)
}

const withdrawnResult = oneMembership.extend({ shown: result })

export async function withdrawYearResultAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, withdrawnResult, raw, withdrawYearResult)
}
