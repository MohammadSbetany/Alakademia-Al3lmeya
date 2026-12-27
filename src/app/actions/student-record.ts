'use server'

import { z } from 'zod'
import {
  authorizeChange, changeInput, enrollInSubject, fail, runAction, transferStudent, type Outcome,
} from '@/lib/academics'

const { id, day, studyYear, confirmed } = changeInput

const transfer = z.strictObject({
  membershipId: id,
  classId: id,
  offeringIds: z.array(id).max(20),
  date: day,
  confirmed,
})

/** `membershipId` is the open main membership of the old class. The result has the new one */
export async function transferStudentAction(raw: unknown): Promise<Outcome<{ membershipId: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, transfer, raw, transferStudent)
}

const singleSubject = {
  classId: id.nullable(), // Without a class, the operation asks for one
  offeringId: id,
  countedStudyYear: studyYear.optional(),
}

const newSubject = z.strictObject({ studentId: id, ...singleSubject, confirmed })

/** One subject, also of another class or study year */
export async function enrollInSubjectAction(raw: unknown): Promise<Outcome<{ enrollmentId: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newSubject, raw, enrollInSubject)
}
