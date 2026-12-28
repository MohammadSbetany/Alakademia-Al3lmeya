import { Prisma, type PrismaClient, type YearResult } from '@/generated/prisma/client'
import { fromColumn } from '@/lib/academics/calendar'
import { accountsMatching, namedLike } from './users'

type Tx = Prisma.TransactionClient

// What the pages of the academic structure show. Only reads: changes are in academic-changes.ts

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

export async function findPassMark(tx: Tx, academicYearId: string): Promise<number> {
  return (await tx.academicYear.findUniqueOrThrow({ where: { id: academicYearId }, select: { passMark: true } })).passMark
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

export const CLASS = {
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
export function findOfferingChoices(tx: Tx, academicYearId: string) {
  return tx.offering.findMany({
    where: { academicYearId },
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

/** The subjects that the class has now, each with the current teachers of its offering */
export function findClassSubjects(tx: Tx, classId: string) {
  return tx.classSubject.findMany({
    where: { classId, removedAt: null },
    select: {
      id: true,
      semester: true,
      subjectId: true,
      offeringId: true,
      offering: {
        select: {
          subject: { select: { name: true } },
          assignments: { where: { endedOn: null }, select: { teacher: TEACHER_NAME }, orderBy: { startedOn: 'asc' } },
        },
      },
    },
    orderBy: { offering: { subject: { name: 'asc' } } },
  })
}

/** The classes of this study year in years that start later (15.3) */
export function findLaterClasses(tx: Tx, studyYear: number, after: Date) {
  return tx.class.findMany({
    where: { studyYear, academicYear: { startDate: { gt: after } } },
    select: CLASS,
    orderBy: [{ academicYear: { startDate: 'asc' } }, { name: 'asc' }, { id: 'asc' }],
  })
}

/** The students with an open main membership in the class. Only what is needed to choose them */
export async function findClassStudents(tx: Tx, classId: string) {
  const memberships = await tx.classMembership.findMany({
    where: { classId, kind: 'MAIN', endedOn: null, result: null, mistakeActionId: null },
    select: { student: { select: { id: true, fullName: true, idNumberLast4: true, deactivatedAt: true } } },
    orderBy: [{ student: { fullName: 'asc' } }, { studentId: 'asc' }],
  })
  return memberships.map((membership) => membership.student)
}

/** The semester of every enrollment of these students in the year that did not end early (9.1) */
export function findCountingEnrollments(tx: Tx, studentIds: string[], academicYearId: string) {
  return tx.enrollment.findMany({
    where: { studentId: { in: studentIds }, endedOn: null, offering: { academicYearId } },
    select: { studentId: true, offering: { select: { semester: true } } },
  })
}

export function findOffering(tx: Tx, id: string) {
  return tx.offering.findUnique({
    where: { id },
    select: {
      id: true,
      semester: true,
      subject: { select: { name: true } },
      academicYear: { select: { id: true, startDate: true, endDate: true } },
      classSubjects: {
        where: { removedAt: null },
        select: { class: { select: CLASS } },
        orderBy: { class: { name: 'asc' } },
      },
      assignments: {
        select: {
          id: true,
          teacherId: true,
          startedOn: true,
          endedOn: true,
          teacher: { select: { fullName: true, idNumberLast4: true, deactivatedAt: true } },
        },
        orderBy: [{ startedOn: 'asc' }, { createdAt: 'asc' }],
      },
    },
  })
}

/** Teachers who can be assigned: not those who already are. `search` is a part of the name or phone number */
export function findTeacherChoices(tx: Tx, search: string, exceptIds: string[]) {
  return tx.user.findMany({
    where: { ...accountsMatching({ search, role: 'TEACHER' }), id: { notIn: exceptIds } },
    select: { id: true, fullName: true, idNumberLast4: true, deactivatedAt: true },
    orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
    take: 20,
  })
}

/** Enrollments that did not end early, also completed ones */
const inOffering = (offeringId: string): Prisma.EnrollmentWhereInput => ({ offeringId, endedOn: null })

/** Every class with its year, for choosing where a student goes. The latest year first */
export function findAllClasses(tx: Tx) {
  return tx.class.findMany({
    select: CLASS,
    orderBy: [{ academicYear: { startDate: 'desc' } }, { studyYear: 'asc' }, { name: 'asc' }, { id: 'asc' }],
  })
}

/** Students by name or phone number. Without a search only the active ones. The phone number is not returned */
const students = (search: string): Prisma.UserWhereInput =>
  accountsMatching({ search, role: 'STUDENT', active: search ? undefined : true })

export function countStudents(tx: Tx, search: string): Promise<number> {
  return tx.user.count({ where: students(search) })
}

export function findStudents(tx: Tx, search: string, page: { skip: number; take: number }) {
  return tx.user.findMany({
    where: students(search),
    select: { id: true, fullName: true, idNumberLast4: true, deactivatedAt: true },
    orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
    ...page,
  })
}

/** Which of these names more than one student has */
export async function findSharedNames(tx: Tx, names: string[]): Promise<Set<string>> {
  const groups = await tx.user.groupBy({
    by: ['fullName'],
    where: { role: 'STUDENT', fullName: { in: names } },
    _count: true,
  })
  return new Set(groups.filter((group) => group._count > 1).map((group) => group.fullName))
}

/** The students who are in the class now with a main membership */
export async function findMainStudentIds(tx: Tx, classId: string, studentIds: string[]): Promise<Set<string>> {
  const rows = await tx.classMembership.findMany({
    where: { classId, studentId: { in: studentIds }, kind: 'MAIN', endedOn: null, result: null, mistakeActionId: null },
    select: { studentId: true },
  })
  return new Set(rows.map((row) => row.studentId))
}

/** Everyone who ever was in the class, with the name. `search` as in the account list */
export function findClassPeople(tx: Tx, classId: string, search: string) {
  return tx.user.findMany({
    where: { ...accountsMatching({ search }), memberships: { some: { classId } } },
    select: { id: true, fullName: true, idNumberLast4: true },
  })
}

export function findStudentAccount(tx: Tx, id: string) {
  return tx.user.findUnique({
    where: { id, role: 'STUDENT' },
    select: { id: true, fullName: true, deactivatedAt: true },
  })
}

/**
 * 15.1: the students whose latest main class has a year result, without those who passed study year 4.
 * The latest one is chosen first: an older class with a result does not make a student wait.
 */
const waiting = (withDeactivated: boolean) => Prisma.sql`
  (SELECT DISTINCT ON (student_id) id, student_id, class_id, result FROM class_memberships
    WHERE kind = 'MAIN' AND mistake_action_id IS NULL ORDER BY student_id, opened_at DESC) m
  JOIN classes c ON c.id = m.class_id
  JOIN users u ON u.id = m.student_id
  WHERE m.result IS NOT NULL AND NOT (m.result = 'PASSED' AND c.study_year = 4)
    AND (${withDeactivated} OR u.deactivated_at IS NULL)`

export async function countWaiting(tx: Tx, withDeactivated: boolean): Promise<number> {
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM ${waiting(withDeactivated)}`
  return total
}

/** `nextClassId` is the one of the old class */
export type WaitingRow = { membershipId: string; studentId: string; idLast4: string; nextClassId: string | null }

export function findWaiting(
  tx: Tx,
  withDeactivated: boolean,
  { skip, take }: { skip: number; take: number }
): Promise<WaitingRow[]> {
  return tx.$queryRaw<WaitingRow[]>`
    SELECT m.id AS "membershipId", m.student_id AS "studentId", u.id_number_last4 AS "idLast4",
      c.next_class_id AS "nextClassId"
    FROM ${waiting(withDeactivated)}
    ORDER BY u.full_name, u.id LIMIT ${take} OFFSET ${skip}`
}

/** Those of these students who are on the list, also deactivated ones */
export function findWaitingAmong(tx: Tx, studentIds: string[]) {
  return tx.$queryRaw<{ studentId: string; nextClassId: string | null; result: YearResult }[]>`
    SELECT m.student_id AS "studentId", c.next_class_id AS "nextClassId", m.result::text AS result
    FROM ${waiting(true)} AND u.id = ANY(${studentIds}::uuid[])`
}

/** Who did each action, when, and why. Only for admin */
export function findActions(tx: Tx, ids: string[]) {
  return tx.studentAction.findMany({
    where: { id: { in: ids } },
    select: { id: true, reason: true, createdAt: true, recordedBy: { select: { fullName: true } } },
  })
}

/** The memberships that these actions started: after a transfer, the one in the other class */
export function findMembershipsStartedBy(tx: Tx, actionIds: string[]) {
  return tx.classMembership.findMany({
    where: { startActionId: { in: actionIds }, mistakeActionId: null },
    select: { id: true, startActionId: true, class: { select: { name: true } } },
  })
}

export function findEndKinds(tx: Tx, studentId: string) {
  return tx.enrollment.findMany({ where: { studentId, endKind: { not: null } }, select: { id: true, endKind: true } })
}

// ---- For teachers. The permission is part of every query, so there is no way around it (20.5) ----

const taughtBy = (teacherId: string): Prisma.OfferingWhereInput => ({ assignments: { some: { teacherId, endedOn: null } } })

const TAUGHT = {
  id: true,
  subjectId: true,
  semester: true,
  subject: { select: { name: true } },
  academicYear: { select: { startDate: true, endDate: true } },
} satisfies Prisma.OfferingSelect

export function countTaughtOfferings(tx: Tx, teacherId: string): Promise<number> {
  return tx.offering.count({ where: taughtBy(teacherId) })
}

/** The latest year first, then by semester and subject */
export function findTaughtOfferings(tx: Tx, teacherId: string, page: { skip: number; take: number }) {
  return tx.offering.findMany({
    where: taughtBy(teacherId),
    select: {
      ...TAUGHT,
      classSubjects: {
        where: { removedAt: null },
        select: { class: { select: { name: true, studyYear: true } } },
        orderBy: { class: { name: 'asc' } },
      },
      _count: { select: { enrollments: { where: { endedOn: null } } } },
    },
    orderBy: [{ academicYear: { startDate: 'desc' } }, { semester: 'asc' }, { subject: { name: 'asc' } }, { id: 'asc' }],
    ...page,
  })
}

type Taught = { teacherId: string; offeringId: string }

export function findTaughtOffering(tx: Tx, { teacherId, offeringId }: Taught) {
  return tx.offering.findFirst({ where: { ...taughtBy(teacherId), id: offeringId }, select: TAUGHT })
}

const taughtStudents = ({ teacherId, offeringId }: Taught): Prisma.EnrollmentWhereInput => ({
  ...inOffering(offeringId),
  offering: taughtBy(teacherId),
})

/** The classes that the students of the offering take it with */
export function findTaughtClasses(tx: Tx, taught: Taught) {
  return tx.class.findMany({
    where: { memberships: { some: { enrollments: { some: taughtStudents(taught) } } } },
    select: { id: true, name: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  })
}

type StudentFilter = Taught & { search: string; classId?: string }
const matching = ({ search, classId, ...taught }: StudentFilter): Prisma.EnrollmentWhereInput => ({
  ...taughtStudents(taught),
  membership: { student: namedLike(search), classId },
})

export function countTaughtStudents(tx: Tx, filter: StudentFilter): Promise<number> {
  return tx.enrollment.count({ where: matching(filter) })
}

export function findTaughtStudents(tx: Tx, filter: StudentFilter, page: { skip: number; take: number }) {
  return tx.enrollment.findMany({
    where: matching(filter),
    select: {
      membership: { select: { student: { select: { id: true, fullName: true } }, class: { select: { name: true } } } },
    },
    orderBy: [{ membership: { student: { fullName: 'asc' } } }, { studentId: 'asc' }],
    ...page,
  })
}

/** Null: not a student of this offering, or not an offering of this teacher */
export async function findTaughtStudent(tx: Tx, taught: Taught, studentId: string): Promise<{ fullName: string } | null> {
  const row = await tx.enrollment.findFirst({
    where: { ...taughtStudents(taught), studentId },
    select: { membership: { select: { student: { select: { fullName: true } } } } },
  })
  return row && row.membership.student
}

/** Every entry of the year 3 recitation of one student, with its history, for admin. The one in use is the first
 * that is not cancelled (16.8) */
export function findStudentRecitations(tx: Tx, studentId: string) {
  return tx.year3Recitation.findMany({
    where: { studentId },
    orderBy: [{ recitedOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      result: true,
      recitedOn: true,
      createdAt: true,
      cancelledAt: true,
      recordedBy: { select: { fullName: true } },
      changes: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          oldResult: true,
          oldRecitedOn: true,
          cancelled: true,
          createdAt: true,
          changedBy: { select: { fullName: true } },
        },
      },
    },
  })
}

/** Who recorded or last changed each year result, and when. Only for admin. Null: an automatic change */
export function findResultRecords(tx: Tx, membershipIds: string[]) {
  return tx.classMembership.findMany({
    where: { id: { in: membershipIds }, result: { not: null } },
    select: { id: true, resultAction: { select: { createdAt: true, recordedBy: { select: { fullName: true } } } } },
  })
}

/** For each of these students: the class of an open main membership, when it is not `classId` */
export async function findOpenMainClasses(tx: Tx, classId: string, studentIds: string[]): Promise<Map<string, string>> {
  const rows = await tx.classMembership.findMany({
    where: {
      studentId: { in: studentIds }, classId: { not: classId }, kind: 'MAIN', endedOn: null, result: null,
      mistakeActionId: null,
    },
    select: { studentId: true, classId: true },
  })
  return new Map(rows.map((row) => [row.studentId, row.classId]))
}

/** What a new academy needs before its first lecture, in the order of the guide for admin */
export const SETUP_STEPS = ['year', 'subjects', 'class', 'teachers', 'students'] as const

/** The first step that nobody has done yet. Null: the academy is set up. Five queries at once, so never in a transaction */
export async function findSetupStep(db: PrismaClient): Promise<(typeof SETUP_STEPS)[number] | null> {
  const select = { id: true }
  const found = await Promise.all([
    db.academicYear.findFirst({ select }),
    db.subject.findFirst({ select }),
    db.class.findFirst({ select }),
    db.user.findFirst({ where: { role: 'TEACHER' }, select }),
    db.user.findFirst({ where: { role: 'STUDENT' }, select }),
  ])
  return SETUP_STEPS.find((_step, index) => !found[index]) ?? null
}
