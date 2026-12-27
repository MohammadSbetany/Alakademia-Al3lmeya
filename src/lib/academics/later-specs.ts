import type { YearResult } from '@/generated/prisma/client'
import { placeWaiting } from '@/lib/grades/automatic'
import type { Change } from './change'
import type { MembershipState, StudentState } from './state'
import type { Warning } from './warnings'

// What the operations ask the grades (spec 8). This file reaches them, so only operations of admin and teachers may use it:
// see placing.ts

/** More warnings before admin records a year result. Spec 8 compares the result with the grades (W53, W54) */
export async function resultWarnings(
  _change: Pick<Change, 'tx' | 'now' | 'today'>,
  _student: StudentState,
  _membership: MembershipState,
  _result: YearResult
): Promise<Warning[]> {
  return []
}

/**
 * Something changed that these students may have waited for: a passed year 3 recitation, a next class, an active
 * account (grades 10.4). They are placed after the commit, never inside the change.
 */
export async function placeAfter({ clock, afterCommit }: Pick<Change, 'clock' | 'afterCommit'>, studentIds: string[]): Promise<void> {
  if (studentIds.length > 0) afterCommit.push(() => placeWaiting(studentIds, clock))
}
