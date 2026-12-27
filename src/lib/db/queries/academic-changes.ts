import type { Prisma, Role, Semester } from '@/generated/prisma/client'
import { fromColumn, toColumn } from '@/lib/academics/calendar'
import type { OfferingState, YearDates } from '@/lib/academics/state'

type Tx = Prisma.TransactionClient

// The reads and writes of the operations in lib/academics/. They run only inside runChange()

/**
 * Keeps the acting user from being deactivated until the transaction ends.
 * Returns false when the account is not active any more, or has another role now.
 */
export async function lockActor(tx: Tx, actor: { id: string; role: Role }): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM users
    WHERE id = ${actor.id}::uuid AND role = ${actor.role}::"Role" AND deactivated_at IS NULL
    FOR SHARE`
  return rows.length === 1
}

// ---- Academic years ----

const yearColumns = (dates: YearDates) => ({
  startDate: toColumn(dates.startDate),
  endDate: toColumn(dates.endDate),
  semester1Start: toColumn(dates.semester1Start),
  semester1End: toColumn(dates.semester1End),
  semester2Start: toColumn(dates.semester2Start),
  semester2End: toColumn(dates.semester2End),
})

export async function findYearDates(tx: Tx, id: string): Promise<YearDates | null> {
  const row = await tx.academicYear.findUnique({ where: { id } })
  return (
    row && {
      startDate: fromColumn(row.startDate),
      endDate: fromColumn(row.endDate),
      semester1Start: fromColumn(row.semester1Start),
      semester1End: fromColumn(row.semester1End),
      semester2Start: fromColumn(row.semester2Start),
      semester2End: fromColumn(row.semester2End),
    }
  )
}

/** Also when both years only share one day */
export async function yearOverlaps(tx: Tx, dates: YearDates, exceptId?: string): Promise<boolean> {
  const other = await tx.academicYear.findFirst({
    where: {
      id: { not: exceptId },
      startDate: { lte: toColumn(dates.endDate) },
      endDate: { gte: toColumn(dates.startDate) },
    },
    select: { id: true },
  })
  return other !== null
}

export async function insertYear(tx: Tx, dates: YearDates): Promise<string> {
  const { id } = await tx.academicYear.create({ data: yearColumns(dates), select: { id: true } })
  return id
}

export async function saveYearDates(tx: Tx, id: string, dates: YearDates): Promise<void> {
  await tx.academicYear.update({ where: { id }, data: yearColumns(dates) })
}

/** The students with an active or completed enrollment in these semesters, each one once */
export function countStudentsInSemesters(tx: Tx, academicYearId: string, semesters: Semester[]): Promise<number> {
  const enrollments = { some: { endedOn: null, offering: { academicYearId, semester: { in: semesters } } } }
  return tx.user.count({ where: { memberships: { some: { enrollments } } } })
}

// ---- Subjects ----

export function findSubject(tx: Tx, id: string): Promise<{ name: string; stoppedAt: Date | null } | null> {
  return tx.subject.findUnique({ where: { id }, select: { name: true, stoppedAt: true } })
}

export async function subjectNameTaken(tx: Tx, name: string, exceptId?: string): Promise<boolean> {
  return (await tx.subject.count({ where: { name, id: { not: exceptId } } })) > 0
}

export async function insertSubject(tx: Tx, name: string): Promise<string> {
  const { id } = await tx.subject.create({ data: { name }, select: { id: true } })
  return id
}

export async function saveSubject(tx: Tx, id: string, data: { name: string; stoppedAt: Date | null }): Promise<void> {
  await tx.subject.update({ where: { id }, data })
}

// ---- Classes ----

type ClassRow = { name: string; academicYearId: string; studyYear: number }

export async function classNameTaken(tx: Tx, row: ClassRow, exceptId?: string): Promise<boolean> {
  return (await tx.class.count({ where: { ...row, id: { not: exceptId } } })) > 0
}

export async function insertClass(tx: Tx, data: ClassRow): Promise<string> {
  const { id } = await tx.class.create({ data, select: { id: true } })
  return id
}

export async function insertOfferings(tx: Tx, offerings: OfferingState[]): Promise<void> {
  await tx.offering.createMany({
    data: offerings.map((o) => ({ id: o.id, subjectId: o.subjectId, academicYearId: o.year.id, semester: o.semester })),
  })
}

/** `addedAt` is compared with the moment of year results (10.9), so it is the time of the change */
export async function insertClassSubjects(
  tx: Tx,
  classId: string,
  offerings: OfferingState[],
  addedAt: Date
): Promise<void> {
  await tx.classSubject.createMany({
    data: offerings.map((o) => ({
      classId,
      offeringId: o.id,
      subjectId: o.subjectId,
      semester: o.semester,
      createdAt: addedAt,
    })),
  })
}

/** Undefined: there is no such class */
export async function findNextClassId(tx: Tx, id: string): Promise<string | null | undefined> {
  return (await tx.class.findUnique({ where: { id }, select: { nextClassId: true } }))?.nextClassId
}

export async function saveNextClass(tx: Tx, id: string, nextClassId: string | null): Promise<void> {
  await tx.class.update({ where: { id }, data: { nextClassId } })
}
