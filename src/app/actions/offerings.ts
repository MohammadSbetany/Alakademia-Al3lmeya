'use server'

import { z } from 'zod'
import {
  assignTeacher, authorizeChange, changeInput, endAssignment, fail, runAction, type Outcome,
} from '@/lib/academics'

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
