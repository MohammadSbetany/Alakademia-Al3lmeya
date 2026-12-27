import type { Prisma } from '@/generated/prisma/client'

// What the operations ask about parts of the site that do not exist yet

/**
 * W16 (12.9): the student has attendance, an exam or a grade through this membership.
 * Specs 5, 7 and 8 fill it in. Until then there is nothing to find.
 */
export async function hasAcademicRecords(
  _tx: Prisma.TransactionClient,
  _studentId: string,
  _membershipId: string
): Promise<boolean> {
  return false
}
