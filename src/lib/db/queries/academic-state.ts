import type { Prisma } from '@/generated/prisma/client'
import { fromColumn } from '@/lib/academics/calendar'
import type {
  ClassState, EnrollmentState, MembershipState, OfferingState, StudentState, StudyYear, YearState,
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
  // The entry in use: the latest session, and for the same day the one entered last (16.8)
  const recitations = await tx.year3Recitation.findMany({
    where: { ...ofStudents, cancelledAt: null },
    orderBy: [{ recitedOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    distinct: ['studentId'],
    select: { studentId: true, result: true },
  })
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
          endedOn: day(row.endedOn),
          endedAt: row.endAction?.createdAt ?? null,
          endActionId: row.endActionId,
        })),
    })
  )
  return new Map(students.map((student) => [student.id, student]))
}

/** The student with the whole history, found by one membership. Null: there is no such membership */
export async function loadByMembership(
  tx: Tx,
  id: string
): Promise<{ student: StudentState; membership: MembershipState } | null> {
  const row = await tx.classMembership.findUnique({ where: { id }, select: { studentId: true } })
  if (!row) return null
  const student = (await loadStudents(tx, [row.studentId])).get(row.studentId)!
  return { student, membership: student.memberships.find((m) => m.id === id)! }
}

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

export async function findTaughtOffering(tx: Tx, teacherId: string, offeringId: string): Promise<OfferingState | null> {
  const row = await tx.offering.findFirst({
    where: { id: offeringId, assignments: { some: { teacherId, endedOn: null } } },
    include: OFFERING,
  })
  return row && toOffering(row)
}

/** An open assignment in any offering of the subject, also of a past semester */
export async function teachesSubject(tx: Tx, teacherId: string, subjectId: string): Promise<boolean> {
  const where = { teacherId, endedOn: null, offering: { subjectId } }
  return (await tx.teacherAssignment.findFirst({ where, select: { id: true } })) !== null
}

/** How each enrollment of the student in this offering ended, with the classes it was moved away from */
export async function findEnrollmentEnds(tx: Tx, studentId: string, offeringId: string) {
  const rows = await tx.enrollment.findMany({
    where: { studentId, offeringId },
    select: {
      endedOn: true,
      membership: { select: { endedOn: true, result: true, mistakeActionId: true } },
      moves: { select: { movedOn: true, fromMembership: { select: { mistakeActionId: true } } } },
    },
  })
  return rows.map(({ endedOn, membership, moves }) => ({
    endedOn: day(endedOn),
    membership: {
      endedOn: day(membership.endedOn),
      hasResult: membership.result !== null,
      byMistake: membership.mistakeActionId !== null,
    },
    moves: moves.map((move) => ({
      movedOn: fromColumn(move.movedOn),
      byMistake: move.fromMembership.mistakeActionId !== null,
    })),
  }))
}
