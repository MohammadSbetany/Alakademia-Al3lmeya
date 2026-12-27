import type { Prisma } from '@/generated/prisma/client'
import { fromColumn } from '@/lib/academics/calendar'
import { accountsMatching } from './users'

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
      academicYear: { select: { startDate: true, endDate: true } },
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

export function countOfferingStudents(tx: Tx, offeringId: string): Promise<number> {
  return tx.enrollment.count({ where: inOffering(offeringId) })
}

export function findOfferingStudents(tx: Tx, offeringId: string, page: { skip: number; take: number }) {
  return tx.enrollment.findMany({
    where: inOffering(offeringId),
    select: {
      membership: {
        select: {
          student: { select: { id: true, fullName: true, deactivatedAt: true } },
          class: { select: { name: true } },
        },
      },
    },
    orderBy: [{ membership: { student: { fullName: 'asc' } } }, { studentId: 'asc' }],
    ...page,
  })
}
