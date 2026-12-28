import type { YearResult } from '@/generated/prisma/client'
import { loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { resultByHandWarnings } from '@/lib/grades'
import { placeWaiting } from '@/lib/grades/automatic'
import type { Change } from './change'
import type { MembershipState, StudentState } from './state'
import type { Warning } from './warnings'

// What the operations ask the grades (spec 8). This file reaches them, so only operations of admin and teachers may use it:
// see placing.ts

/**
 * More warnings before admin records a year result: it does not fit the released grades (W53, W54, grades 10.10).
 * One list for each membership, in the same order. One read for all of them, because a whole class can get a result at once
 */
export async function resultWarnings(
  { tx, now, today }: Pick<Change, 'tx' | 'now' | 'today'>,
  memberships: { student: StudentState; membership: MembershipState }[],
  result: YearResult
): Promise<Warning[][]> {
  const studentIds = [...new Set(memberships.map(({ student }) => student.id))]
  const facts = Map.groupBy(await loadStudentFacts(tx, studentIds, now), (fact) => fact.studentId)
  return memberships.map(({ student, membership }) =>
    resultByHandWarnings(student, facts.get(student.id) ?? [], membership, result, today)
  )
}

/**
 * Something changed that these students may have waited for: a passed year 3 recitation, a next class, an active
 * account (grades 10.4). They are placed after the commit, never inside the change.
 */
export async function placeAfter({ clock, afterCommit }: Pick<Change, 'clock' | 'afterCommit'>, studentIds: string[]): Promise<void> {
  if (studentIds.length > 0) afterCommit.push(() => placeWaiting(studentIds, clock))
}
