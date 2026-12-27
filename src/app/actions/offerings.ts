'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import {
  assignTeacher, authorizeChange, changeInput, endAssignment, fail, runAction, type Outcome,
} from '@/lib/academics'
import { saveTeacherSearch } from '@/lib/accounts/search-cookie'
import { requireAuth, requireRole } from '@/lib/auth'

const { id, day, confirmed } = changeInput

const newAssignment = z.strictObject({ offeringId: id, teacherId: id, startedOn: day, confirmed })

export async function assignTeacherAction(raw: unknown): Promise<Outcome<{ id: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newAssignment, raw, assignTeacher)
}

const endedAssignment = z.strictObject({ assignmentId: id })

export async function endAssignmentAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, endedAssignment, raw, endAssignment)
}

// A field that is missing, or that is a file, counts as empty
// Without a real ID, the page answers "not found"
const searchForm = z.object({ offeringId: id.catch('unknown'), search: z.string().catch('') })

/** The text can be a phone number, so it goes into a cookie and not into the address */
export async function searchTeachersAction(form: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const { offeringId, search } = searchForm.parse(Object.fromEntries(form))
  await saveTeacherSearch(form.has('all') ? '' : search)
  redirect(`/admin/offerings/${offeringId}`)
}
