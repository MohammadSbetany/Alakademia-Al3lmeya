import type { Prisma } from '@/generated/prisma/client'
import { findEnrollmentEnds, findTaughtOffering, findTaughtSubjects } from '@/lib/db/queries/academic-state'
import type { Day } from './calendar'
import type { OfferingState } from './state'

// What a person may use, for later specs. Callers take the teacher or student from the session (20.8).

/**
 * Every subject that the teacher was ever assigned to, with the academic year of the offering, each pair once.
 * Also from ended assignments: a teacher keeps the books of these subjects. No other access follows from it.
 */
export const taughtSubjects = (
  tx: Prisma.TransactionClient,
  teacherId: string
): Promise<{ subjectId: string; academicYearId: string }[]> => findTaughtSubjects(tx, teacherId)

/**
 * The table of 21.7. LEFT: nothing that was added after `endedOn`. FINISHED: the year has a result.
 * NONE: never there, or only by mistake.
 */
export type Access = { status: 'CURRENT' | 'FINISHED' | 'NONE' } | { status: 'LEFT'; endedOn: Day }

/** This is not a permission: the caller still checks who asks */
export async function offeringAccess(
  tx: Prisma.TransactionClient,
  studentId: string,
  offeringId: string
): Promise<Access> {
  const found = (await findEnrollmentEnds(tx, studentId, offeringId)).flatMap((e): Access[] => {
    const endedOn = e.endedOn ?? e.membership.endedOn
    const last: Access = endedOn
      ? { status: 'LEFT', endedOn }
      : { status: e.membership.hasResult ? 'FINISHED' : 'CURRENT' }
    return [
      ...(e.membership.byMistake ? [] : [last]),
      // The time with an earlier class counts, also when the later class was a mistake
      ...e.moves.filter((move) => !move.byMistake).map(({ movedOn }) => ({ status: 'LEFT' as const, endedOn: movedOn })),
    ]
  })
  return best(found)
}

const ORDER: Access['status'][] = ['CURRENT', 'FINISHED', 'LEFT', 'NONE']

/** For LEFT the latest day */
function best(found: Access[]): Access {
  const day = (access: Access) => (access.status === 'LEFT' ? access.endedOn : '')
  const rank = (access: Access) => ORDER.indexOf(access.status)
  return found.sort((a, b) => rank(a) - rank(b) || day(b).localeCompare(day(a)))[0] ?? { status: 'NONE' }
}

/** Null for an ID that is wrong, and for an offering without an open assignment of this teacher: the same answer */
export const taughtOffering = (
  tx: Prisma.TransactionClient,
  teacherId: string,
  offeringId: string
): Promise<OfferingState | null> => findTaughtOffering(tx, teacherId, offeringId)
