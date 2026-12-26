import type { Prisma } from '@/generated/prisma/client'
import { fromColumn, hebronDay, type Day } from './calendar'
import type { StudentState } from './state'

/** The table in 21.7. `endedOn`: nothing that is added after this day */
export type Access = { status: 'CURRENT' | 'FINISHED' | 'NONE' } | { status: 'LEFT'; endedOn: Day }

const ORDER = ['CURRENT', 'FINISHED', 'LEFT', 'NONE']
function best(found: Access[]): Access {
  const day = (a: Access) => (a.status === 'LEFT' ? a.endedOn : '')
  return found.sort((a, b) =>
    ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || day(b).localeCompare(day(a)))[0] ?? { status: 'NONE' }
}

type Ends = { endedOn: Date | null; result: unknown }
const ofMembership = (m: Ends): Access =>
  m.endedOn ? { status: 'LEFT', endedOn: fromColumn(m.endedOn) } : { status: m.result ? 'FINISHED' : 'CURRENT' }

export async function classAccess(tx: Prisma.TransactionClient, studentId: string, classId: string): Promise<Access> {
  const rows = await tx.classMembership.findMany({ where: { studentId, classId, mistakeActionId: null } })
  return best(rows.map(ofMembership))
}

export async function offeringAccess(tx: Prisma.TransactionClient, studentId: string, offeringId: string): Promise<Access> {
  const rows = await tx.enrollment.findMany({
    where: { studentId, offeringId },
    include: { membership: true, moves: { include: { fromMembership: true } } },
  })
  return best(rows.flatMap((e) => [
    ...(e.membership.mistakeActionId ? [] : [
      e.endedOn ? { status: 'LEFT' as const, endedOn: fromColumn(e.endedOn) } : ofMembership(e.membership),
    ]),
    // The time with an earlier class counts even if the later class was a mistake
    ...e.moves.filter((m) => !m.fromMembership.mistakeActionId)
      .map((m) => ({ status: 'LEFT' as const, endedOn: fromColumn(m.movedOn) })),
  ]))
}

/** For a teacher: null for an ID that is wrong and for an offering without an open assignment */
export const taughtOffering = (tx: Prisma.TransactionClient, teacherId: string, offeringId: string) =>
  tx.offering.findFirst({
    where: { id: offeringId, assignments: { some: { teacherId, endedOn: null } } },
    include: { subject: true, academicYear: true },
  })

/** 16.5 */
export async function teachesStudent(tx: Prisma.TransactionClient, teacherId: string, studentId: string): Promise<boolean> {
  const row = await tx.enrollment.findFirst({
    where: { studentId, endedOn: null, offering: { assignments: { some: { teacherId, endedOn: null } } } },
    select: { id: true },
  })
  return row !== null
}

export type ClassSubjectOfStudent = { classId: string; subjectId: string; enrolled: boolean }

/** Every subject that stays connected to a class of the student (21.8). Spec 3 shows its book */
export function subjectsByClass(
  s: StudentState, moves: { enrollmentId: string; fromMembershipId: string }[]
): ClassSubjectOfStudent[] {
  const found = new Map<string, ClassSubjectOfStudent>()
  for (const m of s.memberships.filter((x) => !x.mistakeActionId)) {
    const moved = new Set(moves.filter((x) => x.fromMembershipId === m.id).map((x) => x.enrollmentId))
    for (const e of s.enrollments.filter((x) => x.membershipId === m.id || moved.has(x.id))) {
      const row = { classId: m.class.id, subjectId: e.offering.subjectId, enrolled: true }
      found.set(`${row.classId} ${row.subjectId}`, row)
    }
    if (m.kind !== 'MAIN') continue
    for (const l of m.class.links) {
      const key = `${m.class.id} ${l.offering.subjectId}`
      const inTime = (m.endedOn ? hebronDay(l.addedAt) <= m.endedOn : !m.resultAt || l.addedAt <= m.resultAt)
        && (!l.removedAt || l.removedAt > m.createdAt)
      if (inTime && !found.has(key)) found.set(key, { classId: m.class.id, subjectId: l.offering.subjectId, enrolled: false })
    }
  }
  return [...found.values()]
}

/** 15.1. The reasons and left-out subjects come from loadStudents() for the 20 students of the page */
export function waitingStudents(tx: Prisma.TransactionClient, page: number, withDeactivated: boolean) {
  return tx.$queryRaw<{ membershipId: string; studentId: string; total: number }[]>`
    WITH latest AS (
      SELECT DISTINCT ON (student_id) id, student_id, class_id, result
      FROM class_memberships WHERE kind = 'MAIN' AND mistake_action_id IS NULL
      ORDER BY student_id, opened_at DESC
    )
    SELECT l.id AS "membershipId", l.student_id AS "studentId", (count(*) OVER ())::int AS total
    FROM latest l JOIN classes c ON c.id = l.class_id JOIN users u ON u.id = l.student_id
    WHERE l.result IS NOT NULL AND NOT (l.result = 'PASSED' AND c.study_year = 4)
      AND (${withDeactivated} OR u.deactivated_at IS NULL)
    ORDER BY u.full_name, u.id LIMIT 20 OFFSET ${(page - 1) * 20}`
}
