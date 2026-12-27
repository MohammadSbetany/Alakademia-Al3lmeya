'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import {
  assignTeacher, authorizeChange, changeInput, endAssignment, fail, runAction, type Outcome,
} from '@/lib/academics'
import { saveOfferingSearch, saveTeacherSearch } from '@/lib/accounts/search-cookie'
import { requireAuth, requireRole } from '@/lib/auth'
import { asForm } from '@/lib/http/as-form'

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
export async function searchTeachersAction(raw: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const form = asForm(raw)

  const { offeringId, search } = searchForm.parse(Object.fromEntries(form))
  await saveTeacherSearch(form.has('all') ? '' : search)
  redirect(`/admin/offerings/${offeringId}`)
}

const studentSearch = searchForm.extend({ class: id.optional().catch(undefined) })

/** 19.3. The text is the name of a student, so it goes into a cookie and not into the address. The page checks the rights */
export async function searchOfferingStudentsAction(raw: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['TEACHER'])
  const form = asForm(raw)

  const { offeringId, search, class: classId } = studentSearch.parse(Object.fromEntries(form))
  await saveOfferingSearch(offeringId, search)
  redirect(`/teacher/offerings/${offeringId}${classId ? `?class=${classId}` : ''}`)
}
