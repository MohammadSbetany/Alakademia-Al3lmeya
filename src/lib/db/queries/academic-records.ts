import type { Prisma } from '@/generated/prisma/client'

/**
 * W16: a status that somebody recorded through this membership (spec 5, 12.10), also in a lecture that is cancelled or a
 * mistake. One that was changed back to "not recorded" is no record.
 */
export async function hasAttendance(tx: Prisma.TransactionClient, studentId: string, membershipId: string): Promise<boolean> {
  const found = await tx.attendance.findFirst({
    where: { studentId, membershipId, status: { not: null } },
    select: { lectureId: true },
  })
  return found !== null
}

/**
 * W16 (academic-structure 12.9): what the student would not see any more when this membership is marked as a mistake.
 * Any activities or admin grade that was entered, or a semester recitation that was recorded with this class (spec 8, 8.11)
 */
export async function hasGradeRecords(tx: Prisma.TransactionClient, membershipId: string): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ found: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM entered_grades g JOIN enrollments e ON e.id = g.enrollment_id WHERE e.membership_id = ${membershipId}::uuid
    ) OR EXISTS (
      SELECT 1 FROM semester_recitations r
      JOIN class_memberships m ON m.student_id = r.student_id AND m.class_id = r.class_id
      WHERE m.id = ${membershipId}::uuid AND m.kind = 'MAIN' AND r.cancelled_at IS NULL
    ) AS found`
  return row.found
}
