'use server'

import { z } from 'zod'
import {
  authorizeChange, changeCountedYear, changeInput, endEnrollment, enrollInSubject, fail, placeStudent, placeStudents, replaceSubject,
  runAction, transferStudent, undoEnrollment, type Outcome, type RefusedStudent,
} from '@/lib/academics'

const { id, day, reason, studyYear, confirmed } = changeInput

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

const placement = z.strictObject({
  membershipId: id,
  classId: id,
  offeringIds: z.array(id).max(20),
  singles: z.array(z.strictObject(singleSubject)).max(20),
  confirmed,
})

/** `membershipId` is the old main membership with the year result. The result has the new one */
export async function placeStudentAction(raw: unknown): Promise<Outcome<{ membershipId: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, placement, raw, placeStudent)
}

const placements = z.strictObject({ membershipIds: z.array(id).min(1).max(100), classId: id, confirmed })

/** Several students of the waiting list, each with all subjects of the class. The result names who was left out */
export async function placeStudentsAction(raw: unknown): Promise<Outcome<{ refused: RefusedStudent[] }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, placements, raw, placeStudents)
}

/** One subject, also of another class or study year */
export async function enrollInSubjectAction(raw: unknown): Promise<Outcome<{ enrollmentId: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, newSubject, raw, enrollInSubject)
}

const ending = z.strictObject({
  enrollmentId: id,
  kind: z.enum(['LEFT', 'REMOVED']),
  reason,
  endedOn: day,
  confirmed,
})

/** "Left" or "removed" for one subject. The membership and its other subjects stay */
export async function endEnrollmentAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, ending, raw, endEnrollment)
}

// `undoes`: the action that the page showed. An old page must not undo a newer one
const oneEnrollment = z.strictObject({ enrollmentId: id, undoes: id.optional(), confirmed })

export async function undoEnrollmentAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, oneEnrollment, raw, undoEnrollment)
}

const replacement = z.strictObject({ enrollmentId: id, reason, ...singleSubject, confirmed })

/** Ends one subject today and starts another one. The result has the new enrollment */
export async function replaceSubjectAction(raw: unknown): Promise<Outcome<{ enrollmentId: string }>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, replacement, raw, replaceSubject)
}

// `was`: the year that the page showed, so an old page does not write over a newer choice
const countedYear = z.strictObject({ enrollmentId: id, countedStudyYear: studyYear, was: studyYear.optional(), confirmed })

export async function changeCountedYearAction(raw: unknown): Promise<Outcome<null>> {
  const ctx = await authorizeChange(['ADMIN'])
  if (!ctx) return fail('auth.actionForbidden')
  return runAction(ctx, countedYear, raw, changeCountedYear)
}
