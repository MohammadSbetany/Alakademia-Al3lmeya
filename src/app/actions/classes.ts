'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import {
  addClassSubject, authorizeChange, changeInput, createClass, deleteClass, fail, removeClassSubject, runAction,
  getOfferingChoices, updateClass, type OfferingChoiceData, type Outcome, type RefusedStudent,
} from '@/lib/academics'
import { setNextClass } from '@/lib/academics/placing'
import { requireAuth, requireRole } from '@/lib/auth'

const { id, name, studyYear, semester, confirmed } = changeInput

// Without an offering, the class gets a new one
const classSubject = { semester, subjectId: id, offeringId: id.nullable() }

const newClass = z.strictObject({
  name,
  academicYearId: id,
  studyYear,
  subjects: z.array(z.strictObject(classSubject)).max(40),
  confirmed,
})

/** Goes to the page of the new class */
export async function createClassAction(raw: unknown): Promise<Outcome<{ id: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newClass, raw, createClass, (created) => redirect(`/admin/classes/${created.id}`))
}

const classValues = z.strictObject({ name, academicYearId: id, studyYear })
// `shown` is what the page showed when it was opened
const changedClass = classValues.extend({ id, shown: classValues, confirmed })

export async function updateClassAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, changedClass, raw, updateClass)
}

const emptyClass = z.strictObject({ id, shown: classValues })

/** Only a class without anything in it. Goes to the list */
export async function deleteClassAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, emptyClass, raw, deleteClass, () => redirect('/admin/classes'))
}

const addedSubject = z.strictObject({
  classId: id,
  ...classSubject,
  studentIds: z.array(id).max(1_000),
  confirmed,
})

/** The result names the students who were not enrolled, because they are in the offering already */
export async function addClassSubjectAction(raw: unknown): Promise<Outcome<{ refused: RefusedStudent[] }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, addedSubject, raw, addClassSubject)
}

const removedSubject = z.strictObject({ classSubjectId: id, confirmed })

export async function removeClassSubjectAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, removedSubject, raw, removeClassSubject)
}

const nextClass = z.strictObject({ id, nextClassId: id.nullable(), shown: id.nullable() })

export async function setNextClassAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, nextClass, raw, setNextClass)
}

/** Reads only: the form for a new class asks for the offerings of another year */
export async function offeringChoicesAction(raw: unknown): Promise<Outcome<OfferingChoiceData[]>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const academicYearId = id.safeParse(raw)
  if (!academicYearId.success) return fail('academics.staleData')
  return { success: true, data: await getOfferingChoices(academicYearId.data) }
}
