import type { Prisma } from '@/generated/prisma/client'
import { hasAttempts } from '@/lib/db/queries/exam-attempts'

/**
 * W16 (12.9): the student has attendance, an exam or a grade through this membership.
 * Today only exams: specs 5 and 8 add their queries.
 */
export function hasAcademicRecords(
  tx: Prisma.TransactionClient,
  _studentId: string,
  membershipId: string
): Promise<boolean> {
  return hasAttempts(tx, membershipId)
}
