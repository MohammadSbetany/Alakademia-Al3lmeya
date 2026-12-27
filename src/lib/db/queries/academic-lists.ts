import type { Prisma } from '@/generated/prisma/client'
import { fromColumn } from '@/lib/academics/calendar'

type Tx = Prisma.TransactionClient

// What the admin pages of the academic structure show. Only reads: changes are in academic-changes.ts

/** The latest year first */
export async function findYears(tx: Tx) {
  const rows = await tx.academicYear.findMany({ orderBy: { startDate: 'desc' } })
  return rows.map((row) => ({
    id: row.id,
    startDate: fromColumn(row.startDate),
    endDate: fromColumn(row.endDate),
    semester1Start: fromColumn(row.semester1Start),
    semester1End: fromColumn(row.semester1End),
    semester2Start: fromColumn(row.semester2Start),
    semester2End: fromColumn(row.semester2End),
  }))
}

export function countFirstYearClasses(tx: Tx, academicYearId: string): Promise<number> {
  return tx.class.count({ where: { academicYearId, studyYear: 1 } })
}

/** Main memberships of the year's classes that are still open: no result, not left, not a mistake */
export function countOpenMainMemberships(tx: Tx, academicYearId: string): Promise<number> {
  return tx.classMembership.count({
    where: { kind: 'MAIN', endedOn: null, result: null, mistakeActionId: null, class: { academicYearId } },
  })
}

export function findSubjects(tx: Tx): Promise<{ id: string; name: string; stoppedAt: Date | null }[]> {
  return tx.subject.findMany({ select: { id: true, name: true, stoppedAt: true }, orderBy: { name: 'asc' } })
}
