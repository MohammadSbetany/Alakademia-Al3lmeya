import {
  Prisma, type CountedYearSource, type EndKind, type MembershipKind, type RecitationResult, type Role, type Semester,
  type YearResult,
} from '@/generated/prisma/client'
import { fromColumn, toColumn, type Day } from '@/lib/academics/calendar'
import type { OfferingState, YearDates } from '@/lib/academics/state'
import { shareUserQueue } from './users'

type Tx = Prisma.TransactionClient

// The reads and writes of the operations in lib/academics/. They run only inside runChange()

/**
 * Keeps the acting user from being deactivated until the transaction ends.
 * Returns false when the account is not active any more, or has another role now.
 */
export async function lockActor(tx: Tx, actor: { id: string; role: Role }): Promise<boolean> {
  await shareUserQueue(tx, actor.id)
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
  // The pass mark of the year before (spec 8, 5.8). The first year has the default of the column
  const before = await tx.academicYear.findFirst({
    where: { startDate: { lt: toColumn(dates.startDate) } }, orderBy: { startDate: 'desc' }, select: { passMark: true },
  })
  const { id } = await tx.academicYear.create({ data: { ...yearColumns(dates), ...before }, select: { id: true } })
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

export async function saveClass(tx: Tx, id: string, data: ClassRow): Promise<void> {
  await tx.class.update({ where: { id }, data })
}

/** Also students who left, or who were added by mistake */
export async function everHadStudents(tx: Tx, classId: string): Promise<boolean> {
  return (await tx.classMembership.count({ where: { classId } })) > 0
}

/** Those that serve another class now, or have active or completed enrollments through one (4.11) */
export async function offeringsOfOtherClasses(tx: Tx, classId: string, offeringIds: string[]): Promise<Set<string>> {
  const other = { not: classId }
  const links = await tx.classSubject.findMany({
    where: { offeringId: { in: offeringIds }, removedAt: null, classId: other },
    select: { offeringId: true },
  })
  const enrollments = await tx.enrollment.findMany({
    where: { offeringId: { in: offeringIds }, endedOn: null, membership: { classId: other } },
    select: { offeringId: true },
  })
  return new Set([...links, ...enrollments].map((row) => row.offeringId))
}

/** Enrollments and assignments point to the offering, so they follow it */
export async function moveOfferings(tx: Tx, ids: string[], academicYearId: string): Promise<void> {
  await tx.offering.updateMany({ where: { id: { in: ids } }, data: { academicYearId } })
}

/** Undefined: there is no such class */
export async function findNextClassId(tx: Tx, id: string): Promise<string | null | undefined> {
  return (await tx.class.findUnique({ where: { id }, select: { nextClassId: true } }))?.nextClassId
}

/** By class ID, without the classes that have none */
export async function findNextClassIds(tx: Tx, ids: string[]): Promise<Map<string, string>> {
  const rows = await tx.class.findMany({ where: { id: { in: ids }, nextClassId: { not: null } }, select: { id: true, nextClassId: true } })
  return new Map(rows.map((row) => [row.id, row.nextClassId!]))
}

export async function saveNextClass(tx: Tx, id: string, nextClassId: string | null): Promise<void> {
  await tx.class.update({ where: { id }, data: { nextClassId } })
}

/** The students who passed in this class and have no later main class */
export async function findPassedStudents(tx: Tx, classId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ studentId: string }[]>`
    SELECT m.student_id AS "studentId" FROM class_memberships m
    WHERE m.class_id = ${classId}::uuid AND m.kind = 'MAIN' AND m.mistake_action_id IS NULL AND m.result = 'PASSED'
      AND NOT EXISTS (
        SELECT 1 FROM class_memberships later
        WHERE later.student_id = m.student_id AND later.kind = 'MAIN' AND later.mistake_action_id IS NULL
          AND later.opened_at > m.opened_at)`
  return rows.map((row) => row.studentId)
}

/** Null: it does not exist, or was removed */
export function findOpenClassSubject(tx: Tx, id: string): Promise<{ classId: string; offeringId: string } | null> {
  return tx.classSubject.findUnique({
    where: { id, removedAt: null },
    select: { classId: true, offeringId: true },
  })
}

export async function markClassSubjectRemoved(tx: Tx, id: string, removedAt: Date): Promise<void> {
  await tx.classSubject.update({ where: { id }, data: { removedAt } })
}

// ---- Students ----

/** The students with an active or completed enrollment in the offering through this class */
export async function findStudentsThrough(tx: Tx, classId: string, offeringId: string): Promise<string[]> {
  const rows = await tx.enrollment.findMany({
    where: { offeringId, endedOn: null, membership: { classId } },
    select: { studentId: true },
    orderBy: { studentId: 'asc' },
  })
  return rows.map((row) => row.studentId) // Once each: a student has one such enrollment per offering
}

/** The students with an active or completed enrollment in one of the offerings, each one once */
export async function findStudentsIn(tx: Tx, offeringIds: string[]): Promise<string[]> {
  const enrollments = { some: { offeringId: { in: offeringIds }, endedOn: null } }
  const rows = await tx.user.findMany({
    where: { memberships: { some: { enrollments } } },
    select: { id: true },
    orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
  })
  return rows.map((row) => row.id)
}

/** 4.9: the enrollments that took their study year from this class, also the ended ones. Returns what changed */
export async function changeYearsFromClass(
  tx: Tx,
  classId: string,
  countedStudyYear: number
): Promise<{ id: string; studentId: string }[]> {
  const where = { countedYearSource: 'CLASS' as const, membership: { classId } }
  const changed = await tx.enrollment.findMany({
    where,
    select: { id: true, studentId: true },
    orderBy: [{ studentId: 'asc' }, { id: 'asc' }],
  })
  await tx.enrollment.updateMany({ where, data: { countedStudyYear } })
  return changed
}

/** One row for each student whom a change concerns. Enrollments and memberships point to it */
export async function insertActions(
  tx: Tx,
  actions: { id: string; studentId: string; reason?: string }[],
  { actorId, now }: { actorId: string | null; now: Date }
): Promise<void> {
  await tx.studentAction.createMany({
    data: actions.map(({ id, studentId, reason }) => ({
      id,
      studentId,
      reason,
      recordedById: actorId,
      createdAt: now,
    })),
  })
}

export type NewMembership = {
  id: string
  studentId: string
  classId: string
  kind: MembershipKind
  startedOn: Day
  startActionId: string
  /** The moment of the change, also with an earlier start date. It decides which class is the latest */
  openedAt: Date
}

export async function insertMemberships(tx: Tx, memberships: NewMembership[]): Promise<void> {
  await tx.classMembership.createMany({
    data: memberships.map((m) => ({ ...m, startedOn: toColumn(m.startedOn), createdAt: m.openedAt })),
  })
}

export type NewEnrollment = {
  id: string
  studentId: string
  membershipId: string
  offeringId: string
  countedStudyYear: number
  countedYearSource: CountedYearSource
  startedOn: Day
  startActionId: string
  /** The enrollment in the old class that it continues (13.4) */
  transferredFromId?: string
}

export async function insertEnrollments(tx: Tx, enrollments: NewEnrollment[]): Promise<void> {
  await tx.enrollment.createMany({
    data: enrollments.map((e) => ({ ...e, startedOn: toColumn(e.startedOn) })),
  })
}

export async function saveCountedYear(
  tx: Tx,
  enrollmentId: string,
  countedStudyYear: number,
  countedYearSource: CountedYearSource
): Promise<void> {
  await tx.enrollment.update({ where: { id: enrollmentId }, data: { countedStudyYear, countedYearSource } })
}

export type Ending = { id: string; endedOn: Day; actionId: string }

/** One query for all of them. A row that has already ended stays as it is */
export async function endEnrollments(tx: Tx, kind: EndKind, endings: Ending[]): Promise<void> {
  if (endings.length === 0) return
  await tx.$executeRaw`
    UPDATE enrollments SET ended_on = v.ended_on, end_kind = ${kind}::"EndKind",
      end_action_id = v.action_id, updated_at = now()
    FROM ${endingRows(endings)} WHERE enrollments.id = v.id AND enrollments.ended_on IS NULL`
}

export async function endMemberships(tx: Tx, kind: EndKind, endings: Ending[]): Promise<void> {
  if (endings.length === 0) return
  await tx.$executeRaw`
    UPDATE class_memberships SET ended_on = v.ended_on, end_kind = ${kind}::"EndKind",
      end_action_id = v.action_id, updated_at = now()
    FROM ${endingRows(endings)} WHERE class_memberships.id = v.id AND class_memberships.ended_on IS NULL`
}

/** 12.7: the mark lies on top of a leaving or a year result, which stay stored below it */
export async function saveMistake(tx: Tx, membershipId: string, mistakeActionId: string): Promise<void> {
  await tx.classMembership.update({ where: { id: membershipId }, data: { mistakeActionId } })
}

/** A correction keeps the moment of the first result, because 10.9 compares with it. Enrollments are not touched */
export async function saveResults(
  tx: Tx,
  result: YearResult,
  results: { membershipId: string; actionId: string }[],
  now: Date
): Promise<void> {
  await tx.$executeRaw`
    UPDATE class_memberships SET result = ${result}::"YearResult", result_action_id = v.action_id,
      result_at = coalesce(result_at, ${now}), updated_at = now()
    FROM unnest(
      ${results.map((r) => r.membershipId)}::uuid[], ${results.map((r) => r.actionId)}::uuid[]
    ) AS v(id, action_id)
    WHERE class_memberships.id = v.id`
}

/** `openedAt` only when the membership is open afterwards (4) */
export async function clearResult(tx: Tx, id: string, openedAt?: Date): Promise<void> {
  const data = { result: null, resultAt: null, resultActionId: null, openedAt }
  await tx.classMembership.update({ where: { id }, data })
}

/** Undoes the mark, or without one the leaving. `openedAt` only when the membership is open afterwards (4) */
export async function reopenMembership(
  tx: Tx,
  id: string,
  { undo, openedAt }: { undo: 'MISTAKE' | 'END'; openedAt?: Date }
): Promise<void> {
  const cleared = undo === 'MISTAKE' ? { mistakeActionId: null } : { endedOn: null, endKind: null, endActionId: null }
  await tx.classMembership.update({ where: { id }, data: { ...cleared, openedAt } })
}

export async function reopenEnrollments(tx: Tx, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await tx.enrollment.updateMany({
    where: { id: { in: ids } },
    data: { endedOn: null, endKind: null, endActionId: null },
  })
}

/**
 * A transfer was undone, and now the undo is undone: these enrollments are open again, and the old ones have ended with a new
 * action. With the same action on both sides the transfer applies again (grades 8.1), and the next undo finds what belongs together
 */
export async function renewTransfers(tx: Tx, ids: string[]): Promise<void> {
  await tx.$executeRaw`
    UPDATE enrollments SET start_action_id = o.end_action_id, updated_at = now()
    FROM enrollments o
    WHERE enrollments.id = ANY(${ids}::uuid[]) AND o.id = enrollments.transferred_from_id AND o.end_action_id IS NOT NULL
      AND o.end_action_id <> enrollments.start_action_id`
}

const endingRows = (endings: Ending[]) => Prisma.sql`
  unnest(
    ${endings.map((e) => e.id)}::uuid[], ${endings.map((e) => e.endedOn)}::date[],
    ${endings.map((e) => e.actionId)}::uuid[]
  ) AS v(id, ended_on, action_id)`

export type Move = {
  enrollmentId: string
  fromMembershipId: string
  toMembershipId: string
  countedStudyYear: number
  movedOn: Day
  actionId: string
}

/** The enrollments that this action moved from this membership to another one, with the moment of the change */
export async function findMovedAway(tx: Tx, actionId: string, fromMembershipId: string): Promise<Map<string, Date>> {
  const moves = await tx.enrollmentMove.findMany({
    where: { actionId, fromMembershipId },
    select: { enrollmentId: true, createdAt: true },
  })
  return new Map(moves.map((move) => [move.enrollmentId, move.createdAt]))
}

/** The same enrollments, with another class from `movedOn` on (13.3) */
export async function moveEnrollments(tx: Tx, moves: Move[], now: Date): Promise<void> {
  if (moves.length === 0) return
  await tx.$executeRaw`
    UPDATE enrollments SET membership_id = v.membership_id, counted_study_year = v.study_year, updated_at = now()
    FROM unnest(
      ${moves.map((m) => m.enrollmentId)}::uuid[], ${moves.map((m) => m.toMembershipId)}::uuid[],
      ${moves.map((m) => m.countedStudyYear)}::smallint[]
    ) AS v(id, membership_id, study_year)
    WHERE enrollments.id = v.id`
  await tx.enrollmentMove.createMany({
    data: moves.map(({ enrollmentId, fromMembershipId, toMembershipId, movedOn, actionId }) => ({
      enrollmentId,
      fromMembershipId,
      toMembershipId,
      actionId,
      movedOn: toColumn(movedOn),
      createdAt: now,
    })),
  })
}

// ---- Year 3 recitation ----

export type RecitationValues = { result: RecitationResult; recitedOn: Day }
type RecitationRow = RecitationValues & { studentId: string; recordedById: string; cancelled: boolean }

export async function findRecitation(tx: Tx, id: string): Promise<RecitationRow | null> {
  const row = await tx.year3Recitation.findUnique({
    where: { id },
    select: { studentId: true, result: true, recitedOn: true, recordedById: true, cancelledAt: true },
  })
  if (!row) return null
  const { recitedOn, cancelledAt, ...rest } = row
  return { ...rest, recitedOn: fromColumn(recitedOn), cancelled: cancelledAt !== null }
}

export async function insertRecitation(
  tx: Tx,
  { recitedOn, ...data }: RecitationValues & { id: string; studentId: string; recordedById: string },
  now: Date
): Promise<void> {
  await tx.year3Recitation.create({ data: { ...data, recitedOn: toColumn(recitedOn), createdAt: now } })
}

/** Keeps the values from before (16.11). `values` null: the entry is cancelled. Its place in the order stays */
export async function saveRecitation(
  tx: Tx,
  id: string,
  old: RecitationValues,
  values: RecitationValues | null,
  changedById: string,
  now: Date
): Promise<void> {
  await tx.year3RecitationChange.create({
    data: {
      recitationId: id, oldResult: old.result, oldRecitedOn: toColumn(old.recitedOn), cancelled: values === null,
      changedById, createdAt: now,
    },
  })
  const data = values ? { result: values.result, recitedOn: toColumn(values.recitedOn) } : { cancelledAt: now }
  await tx.year3Recitation.update({ where: { id }, data })
}

// ---- Teacher assignments ----

export async function findPerson(tx: Tx, id: string): Promise<{ role: Role; active: boolean } | null> {
  const row = await tx.user.findUnique({ where: { id }, select: { role: true, deactivatedAt: true } })
  return row && { role: row.role, active: row.deactivatedAt === null }
}

export async function hasOpenAssignment(tx: Tx, offeringId: string, teacherId: string): Promise<boolean> {
  return (await tx.teacherAssignment.count({ where: { offeringId, teacherId, endedOn: null } })) > 0
}

/** The offerings with an open assignment of this teacher */
export async function findTaughtOfferings(tx: Tx, teacherId: string): Promise<string[]> {
  const rows = await tx.teacherAssignment.findMany({ where: { teacherId, endedOn: null }, select: { offeringId: true } })
  return rows.map((row) => row.offeringId)
}

export async function insertAssignment(
  tx: Tx,
  { startedOn, ...data }: { offeringId: string; teacherId: string; startedOn: Day; startedById: string }
): Promise<string> {
  const row = { ...data, startedOn: toColumn(startedOn) }
  const { id } = await tx.teacherAssignment.create({ data: row, select: { id: true } })
  return id
}

/** Null: it does not exist, or has ended already */
export function findOpenAssignment(tx: Tx, id: string): Promise<{ offeringId: string; teacherId: string } | null> {
  return tx.teacherAssignment.findUnique({
    where: { id, endedOn: null },
    select: { offeringId: true, teacherId: true },
  })
}

export async function saveAssignmentEnd(tx: Tx, id: string, endedOn: Day, endedById: string): Promise<void> {
  await tx.teacherAssignment.update({ where: { id }, data: { endedOn: toColumn(endedOn), endedById } })
}
