import type { Prisma } from '@/generated/prisma/client'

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
