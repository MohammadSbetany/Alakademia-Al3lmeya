import type { Prisma, YearResult } from '@/generated/prisma/client'
import type { Change } from './change'
import type { MembershipState, StudentState } from './state'
import type { Warning } from './warnings'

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

/** More warnings before admin records a year result. Spec 8 compares the result with the grades (W53, W54) */
export async function resultWarnings(
  _tx: Prisma.TransactionClient,
  _student: StudentState,
  _membership: MembershipState,
  _result: YearResult
): Promise<Warning[]> {
  return []
}

/**
 * Something changed that these students may have waited for: a passed year 3 recitation, a next class, an active
 * account. Spec 8 adds its automatic placement to `afterCommit`. It must not run inside the change.
 */
export async function placeAfter(_change: Pick<Change, 'clock' | 'afterCommit'>, _studentIds: string[]): Promise<void> {}
