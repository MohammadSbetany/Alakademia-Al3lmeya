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

const CLASS = {
  id: true,
  name: true,
  studyYear: true,
  nextClassId: true,
  academicYear: { select: { id: true, startDate: true, endDate: true } },
} satisfies Prisma.ClassSelect

type ClassFilter = { academicYearId: string; studyYear?: number }

export function countClasses(tx: Tx, where: ClassFilter): Promise<number> {
  return tx.class.count({ where })
}

/** By study year, then by name. The ID makes the order complete */
export function findClasses(tx: Tx, where: ClassFilter, page: { skip: number; take: number }) {
  return tx.class.findMany({ where, select: CLASS, orderBy: [{ studyYear: 'asc' }, { name: 'asc' }, { id: 'asc' }], ...page })
}

export function findClass(tx: Tx, id: string) {
  return tx.class.findUnique({ where: { id }, select: CLASS })
}

const TEACHER_NAME = { select: { fullName: true, deactivatedAt: true } } as const

/** What admin sees of an offering before choosing it: its classes and its teachers (5.7) */
export function findOfferingChoices(tx: Tx) {
  return tx.offering.findMany({
    select: {
      id: true,
      subjectId: true,
      academicYearId: true,
      semester: true,
      classSubjects: {
        where: { removedAt: null },
        select: { class: { select: CLASS } },
        orderBy: { class: { name: 'asc' } },
      },
      assignments: { where: { endedOn: null }, select: { teacher: TEACHER_NAME }, orderBy: { startedOn: 'asc' } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
}
