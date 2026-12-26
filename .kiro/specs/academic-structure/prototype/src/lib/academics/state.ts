import type { Prisma } from '@/generated/prisma/client'
import type {
  CountedYearSource, EndKind, MembershipKind, Role, Semester, YearResult,
} from '@/generated/prisma/enums'
import { fromColumn, type Day } from './calendar'

export type YearState = { id: string; startDate: Day; semesterEnd: Record<Semester, Day> }
export type OfferingState = {
  id: string; subjectId: string; subject: string; semester: Semester; year: YearState
}
export type ClassLink = { offering: OfferingState; addedAt: Date; removedAt: Date | null }
export type ClassState = { id: string; name: string; studyYear: number; year: YearState; links: ClassLink[] }
export type MembershipState = {
  id: string; kind: MembershipKind; class: ClassState; startedOn: Day; openedAt: Date; createdAt: Date
  endedOn: Day | null; endKind: EndKind | null; endActionId: string | null
  result: YearResult | null; resultAt: Date | null; mistakeActionId: string | null
}
export type EnrollmentState = {
  id: string; membershipId: string; offering: OfferingState
  countedStudyYear: number; countedYearSource: CountedYearSource
  startedOn: Day; startActionId: string
  /** `endedOn` is the day that admin chose, `endedAt` the moment when it was recorded */
  endedOn: Day | null; endActionId: string | null; endedAt: Date | null
}
export type StudentState = {
  id: string; name: string; role: Role; active: boolean; year3Passed: boolean
  memberships: MembershipState[]; enrollments: EnrollmentState[]
}

const offeringInclude = { subject: true, academicYear: true } as const
type OfferingRow = Prisma.OfferingGetPayload<{ include: typeof offeringInclude }>
type YearRow = OfferingRow['academicYear']

const toYear = (y: YearRow): YearState => ({
  id: y.id, startDate: fromColumn(y.startDate),
  semesterEnd: { FIRST: fromColumn(y.semester1End), SECOND: fromColumn(y.semester2End) },
})
export const toOffering = (o: OfferingRow): OfferingState => ({
  id: o.id, subjectId: o.subjectId, subject: o.subject.name, semester: o.semester, year: toYear(o.academicYear),
})
const day = (value: Date | null) => (value ? fromColumn(value) : null)

export async function loadClasses(tx: Prisma.TransactionClient, ids: string[]): Promise<Map<string, ClassState>> {
  const rows = await tx.class.findMany({
    where: { id: { in: ids } },
    include: { academicYear: true, subjects: { include: { offering: { include: offeringInclude } }, orderBy: { createdAt: 'asc' } } },
  })
  return new Map(rows.map((c) => [c.id, {
    id: c.id, name: c.name, studyYear: c.studyYear, year: toYear(c.academicYear),
    links: c.subjects.map((s) => ({ offering: toOffering(s.offering), addedAt: s.createdAt, removedAt: s.removedAt })),
  }]))
}

/** Everything the rules need about these students. The history of one student is small. */
export async function loadStudents(tx: Prisma.TransactionClient, ids: string[]): Promise<Map<string, StudentState>> {
  const users = await tx.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, fullName: true, role: true, deactivatedAt: true },
  })
  const memberships = await tx.classMembership.findMany({ where: { studentId: { in: ids } } })
  const enrollments = await tx.enrollment.findMany({
    where: { studentId: { in: ids } },
    include: { offering: { include: offeringInclude }, endAction: { select: { createdAt: true } } },
  })
  const recitations = await tx.year3Recitation.findMany({
    where: { studentId: { in: ids }, cancelledAt: null },
    orderBy: [{ recitedOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    distinct: ['studentId'],
  })
  const classes = await loadClasses(tx, [...new Set(memberships.map((m) => m.classId))])
  return new Map(users.map((u) => [u.id, {
    id: u.id, name: u.fullName, role: u.role, active: u.deactivatedAt === null,
    year3Passed: recitations.some((r) => r.studentId === u.id && r.result === 'PASSED'),
    memberships: memberships.filter((m) => m.studentId === u.id).map((m) => ({
      id: m.id, kind: m.kind, class: classes.get(m.classId)!, startedOn: fromColumn(m.startedOn),
      openedAt: m.openedAt, createdAt: m.createdAt, resultAt: m.resultAt, endedOn: day(m.endedOn), endKind: m.endKind, endActionId: m.endActionId,
      result: m.result, mistakeActionId: m.mistakeActionId,
    })),
    enrollments: enrollments.filter((e) => e.studentId === u.id).map((e) => ({
      id: e.id, membershipId: e.membershipId, offering: toOffering(e.offering),
      countedStudyYear: e.countedStudyYear, countedYearSource: e.countedYearSource,
      startedOn: fromColumn(e.startedOn), startActionId: e.startActionId, endedOn: day(e.endedOn), endActionId: e.endActionId,
      endedAt: e.endAction?.createdAt ?? null,
    })),
  }]))
}
