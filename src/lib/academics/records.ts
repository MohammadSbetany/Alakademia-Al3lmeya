import type { Prisma } from '@/generated/prisma/client'
import { hasAttendance, hasGradeRecords } from '@/lib/db/queries/academic-records'
import { hasAttempts } from '@/lib/db/queries/exam-attempts'

/**
 * W16 (12.9): the student has attendance, an exam or a grade through this membership.
 * Each spec has its own query: spec 5 the attendance, spec 7 the exams, spec 8 the entered grades and the semester recitations.
 */
export async function hasAcademicRecords(
  tx: Prisma.TransactionClient,
  studentId: string,
  membershipId: string
): Promise<boolean> {
  return (
    (await hasAttendance(tx, studentId, membershipId)) ||
    (await hasAttempts(tx, membershipId)) ||
    (await hasGradeRecords(tx, membershipId))
  )
}
