'use server'

import { z } from 'zod'
import {
  addStudents, authorizeChange, changeInput, fail, runAction, type AddResult, type Outcome,
} from '@/lib/academics'

const { id, day, confirmed } = changeInput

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
