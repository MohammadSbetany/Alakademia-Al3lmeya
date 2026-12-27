import type { Prisma, RecitationResult, YearResult } from '@/generated/prisma/client'
import { fromColumn, type Day } from '@/lib/academics/calendar'
import type {
  ClassState, EnrollmentState, MembershipState, MoveState, OfferingState, StudentState, StudyYear, YearState,
} from '@/lib/academics/state'

type Tx = Prisma.TransactionClient

const OFFERING = { subject: true, academicYear: true } as const
type OfferingRow = Prisma.OfferingGetPayload<{ include: typeof OFFERING }>

const day = (value: Date | null) => value && fromColumn(value)

const toYear = (row: OfferingRow['academicYear']): YearState => ({
  id: row.id,
  startDate: fromColumn(row.startDate),
  semesterEnd: { FIRST: fromColumn(row.semester1End), SECOND: fromColumn(row.semester2End) },
})

const toOffering = (row: OfferingRow): OfferingState => ({
  id: row.id,
  subjectId: row.subjectId,
  subject: row.subject.name,
  semester: row.semester,
  year: toYear(row.academicYear),
})

export async function loadYear(tx: Tx, id: string): Promise<YearState | null> {
  const row = await tx.academicYear.findUnique({ where: { id } })
  return row && toYear(row)
}

export async function loadOffering(tx: Tx, id: string): Promise<OfferingState | null> {
  const row = await tx.offering.findUnique({ where: { id }, include: OFFERING })
  return row && toOffering(row)
}

/** An ID that does not exist is not in the result. The subjects of a class include the removed ones. */
export async function loadClasses(tx: Tx, ids: string[]): Promise<Map<string, ClassState>> {
  const rows = await tx.class.findMany({
    where: { id: { in: ids } },
    include: {
      academicYear: true,
      subjects: { include: { offering: { include: OFFERING } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
    },
  })
  const classes = rows.map(
    (row): ClassState => ({
      id: row.id,
      name: row.name,
      studyYear: row.studyYear as StudyYear, // A check constraint allows only 1 to 4
      year: toYear(row.academicYear),
      links: row.subjects.map((link) => ({
        offering: toOffering(link.offering),
        addedAt: link.createdAt,
        removedAt: link.removedAt,
      })),
    })
  )
  return new Map(classes.map((state) => [state.id, state]))
}

/**
 * The whole history of these people, with the same number of queries for one and for many.
 * An ID that does not exist is not in the result.
 */
export async function loadStudents(tx: Tx, ids: string[]): Promise<Map<string, StudentState>> {
  const ofStudents = { studentId: { in: ids } }
  const users = await tx.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, fullName: true, role: true, deactivatedAt: true },
  })
  const memberships = await tx.classMembership.findMany({
    where: ofStudents,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  const enrollments = await tx.enrollment.findMany({
    where: ofStudents,
    include: { offering: { include: OFFERING }, endAction: { select: { createdAt: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  const recitations = await findRecitationsInUse(tx, ids)
  const classes = await loadClasses(tx, [...new Set(memberships.map((row) => row.classId))])

  const students = users.map(
    (user): StudentState => ({
      id: user.id,
      name: user.fullName,
      role: user.role,
      active: user.deactivatedAt === null,
      year3Passed: recitations.some((row) => row.studentId === user.id && row.result === 'PASSED'),
      memberships: memberships
        .filter((row) => row.studentId === user.id)
        .map((row) => ({
          id: row.id,
          kind: row.kind,
          class: classes.get(row.classId)!,
          startedOn: fromColumn(row.startedOn),
          openedAt: row.openedAt,
          createdAt: row.createdAt,
          endedOn: day(row.endedOn),
          endKind: row.endKind,
          endActionId: row.endActionId,
          result: row.result,
          resultAt: row.resultAt,
          mistakeActionId: row.mistakeActionId,
        })),
      enrollments: enrollments
        .filter((row) => row.studentId === user.id)
        .map((row) => ({
          id: row.id,
          membershipId: row.membershipId,
          offering: toOffering(row.offering),
          countedStudyYear: row.countedStudyYear as StudyYear,
          countedYearSource: row.countedYearSource,
          startedOn: fromColumn(row.startedOn),
          startActionId: row.startActionId,
          transferredFromId: row.transferredFromId,
          endedOn: day(row.endedOn),
          endedAt: row.endAction?.createdAt ?? null,
          endActionId: row.endActionId,
        })),
    })
  )
  return new Map(students.map((student) => [student.id, student]))
}

type WithMembership = { student: StudentState; membership: MembershipState }

/** Each membership with its student and the whole history, in the order of `ids`. Without those that do not exist */
export async function loadByMemberships(tx: Tx, ids: string[]): Promise<WithMembership[]> {
  const rows = await tx.classMembership.findMany({ where: { id: { in: ids } }, select: { studentId: true } })
  const students = await loadStudents(tx, [...new Set(rows.map((row) => row.studentId))])
  const found = new Map(
    [...students.values()].flatMap((student) => student.memberships.map((m) => [m.id, { student, membership: m }] as const))
  )
  return ids.flatMap((id) => found.get(id) ?? [])
}

/** Null: there is no such membership */
export const loadByMembership = async (tx: Tx, id: string): Promise<WithMembership | null> =>
  (await loadByMemberships(tx, [id]))[0] ?? null

export async function loadByEnrollment(
  tx: Tx,
  id: string
): Promise<{ student: StudentState; enrollment: EnrollmentState; membership: MembershipState } | null> {
  const row = await tx.enrollment.findUnique({ where: { id }, select: { studentId: true } })
  if (!row) return null
  const student = (await loadStudents(tx, [row.studentId])).get(row.studentId)!
  const enrollment = student.enrollments.find((e) => e.id === id)!
  return { student, enrollment, membership: student.memberships.find((m) => m.id === enrollment.membershipId)! }
}

/** The year 3 recitation in use: the latest session, and for the same day the one entered last (16.8) */
export async function findRecitationsInUse(
  tx: Tx,
  studentIds: string[]
): Promise<{ id: string; studentId: string; result: RecitationResult; recitedOn: Day }[]> {
  const rows = await tx.year3Recitation.findMany({
    where: { studentId: { in: studentIds }, cancelledAt: null },
    orderBy: [{ recitedOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    distinct: ['studentId'],
    select: { id: true, studentId: true, result: true, recitedOn: true },
  })
  return rows.map((row) => ({ ...row, recitedOn: fromColumn(row.recitedOn) }))
}

/** The enrollments of these students that moved from one class to another (13.3) */
export function loadMoves(tx: Tx, studentIds: string[]): Promise<MoveState[]> {
  return tx.enrollmentMove.findMany({
    where: { enrollment: { studentId: { in: studentIds } } },
    select: { enrollmentId: true, fromMembershipId: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
}

// ---- What a person may use, for access.ts ----

type Period = { endedOn: Day | null; finished: boolean }
type PeriodRow = { endedOn: Date | null; result: YearResult | null }
const toPeriod = (row: PeriodRow): Period => ({ endedOn: day(row.endedOn), finished: row.result !== null })

/** The student's times in the class. A mistake is not one of them */
export async function findClassPeriods(tx: Tx, studentId: string, classId: string): Promise<Period[]> {
  const rows = await tx.classMembership.findMany({
    where: { studentId, classId, mistakeActionId: null },
    select: { endedOn: true, result: true },
  })
  return rows.map(toPeriod)
}

/** The student's times in the offering, also with an earlier class before a move */
export async function findOfferingPeriods(tx: Tx, studentId: string, offeringId: string): Promise<Period[]> {
  const rows = await tx.enrollment.findMany({
    where: { studentId, offeringId },
    select: {
      endedOn: true,
      membership: { select: { endedOn: true, result: true, mistakeActionId: true } },
      moves: { where: { fromMembership: { mistakeActionId: null } }, select: { movedOn: true } },
    },
  })
  return rows.flatMap(({ endedOn, membership, moves }) => [
    ...(membership.mistakeActionId ? [] : [toPeriod(endedOn ? { endedOn, result: null } : membership)]),
    ...moves.map((move) => ({ endedOn: fromColumn(move.movedOn), finished: false })),
  ])
}

const taughtNow = (teacherId: string) => ({ assignments: { some: { teacherId, endedOn: null } } })

/** The permission is part of the query, so an ID of another offering looks like one that does not exist */
export async function findTaughtOffering(tx: Tx, teacherId: string, offeringId: string): Promise<OfferingState | null> {
  const row = await tx.offering.findFirst({ where: { id: offeringId, ...taughtNow(teacherId) }, include: OFFERING })
  return row && toOffering(row)
}

export async function hasTaughtEnrollment(tx: Tx, teacherId: string, studentId: string): Promise<boolean> {
  const where = { studentId, endedOn: null, offering: taughtNow(teacherId) }
  return (await tx.enrollment.findFirst({ where, select: { id: true } })) !== null
}

/** From open and ended assignments, each subject and year once */
export function findTaughtSubjects(
  tx: Tx,
  teacherId: string
): Promise<{ subjectId: string; academicYearId: string }[]> {
  return tx.offering.findMany({
    where: { assignments: { some: { teacherId } } },
    select: { subjectId: true, academicYearId: true },
    distinct: ['subjectId', 'academicYearId'],
    orderBy: [{ academicYearId: 'asc' }, { subjectId: 'asc' }],
  })
}

/** An open assignment in any offering of the subject, also of a past semester */
export async function teachesSubject(tx: Tx, teacherId: string, subjectId: string): Promise<boolean> {
  const where = { teacherId, endedOn: null, offering: { subjectId } }
  return (await tx.teacherAssignment.findFirst({ where, select: { id: true } })) !== null
}
