'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import {
  authorizeChange, changeInput, createClass, fail, runAction, setNextClass, type Outcome,
} from '@/lib/academics'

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

const nextClass = z.strictObject({ id, nextClassId: id.nullable() })

export async function setNextClassAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, nextClass, raw, setNextClass)
}
