import type { Prisma, YearResult } from '@/generated/prisma/client'
import { hasGradeRecords } from '@/lib/db/queries/academic-records'
import type { Change } from './change'
import type { MembershipState, StudentState } from './state'
import type { Warning } from './warnings'

// What the operations ask about parts of the site that do not exist yet

/**
 * W16 (12.9): the student has attendance, an exam or a grade through this membership.
 * Each spec adds its own query: so far spec 8 with the entered grades and the semester recitations.
 */
export async function hasAcademicRecords(
  tx: Prisma.TransactionClient,
  _studentId: string,
  membershipId: string
): Promise<boolean> {
  return hasGradeRecords(tx, membershipId)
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
