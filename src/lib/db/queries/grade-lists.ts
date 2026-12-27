import { Prisma } from '@/generated/prisma/client'
import { pendingResults, type EnrollmentFact, type PendingResult } from '@/lib/grades'
import { countingAttempts, TOTAL } from './exam-points'
import { isTransferredTo, loadFacts } from './grade-facts'

// The lists of admin (13.6). SQL finds a small number of candidates and never leaves one out. The pure functions decide,
// so each rule of a grade is written once. They hold hidden results too: only for pages of admin

type Tx = Prisma.TransactionClient

/** In pieces, so one query never gets all enrollments of many years */
async function factsOf(tx: Tx, ids: string[], now: Date): Promise<EnrollmentFact[]> {
  const found: EnrollmentFact[] = []
  for (let i = 0; i < ids.length; i += 2000) found.push(...(await loadFacts(tx, ids.slice(i, i + 2000), now)))
  return found
}

/**
 * 7.5: results of exams that wait for a decision of admin. A result has the points of the last decision about it, unless the student has another
 * attempt now, or the exam was corrected afterwards or has other points in total. Those are the candidates.
 * A moved grade can change with the old class, so it always is one. The old enrollment of a transfer still has its own results
 */
export async function waitingResults(tx: Tx, now: Date): Promise<PendingResult[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    WITH last AS (
      SELECT DISTINCT ON (enrollment_id, exam_id) enrollment_id, exam_id, value
      FROM entered_grades WHERE exam_id IS NOT NULL ORDER BY enrollment_id, exam_id, number DESC
    ),
    ex AS MATERIALIZED (
      SELECT e.id, e.offering_id, e.corrected_at, ${TOTAL}::numeric AS total
      FROM exams e WHERE e.type <> 'DEMO' AND e.cancelled_at IS NULL
    ),
    watched AS MATERIALIZED (
      SELECT e.id, e.student_id, e.transferred_from_id IS NOT NULL AS moved, l.value IS NOT NULL AS admin,
        x.id AS exam_id, x.corrected_at, x.total
      FROM enrollments e JOIN class_memberships m ON m.id = e.membership_id JOIN ex x ON x.offering_id = e.offering_id
      LEFT JOIN last l ON l.enrollment_id = e.id AND l.exam_id = x.id
      WHERE (e.ended_on IS NULL OR ${isTransferredTo}) AND m.mistake_action_id IS NULL AND (
        l.value IS NOT NULL OR EXISTS (SELECT 1 FROM grade_releases r WHERE r.enrollment_id = e.id AND r.ended_at IS NULL)
      )
    ),
    counting AS MATERIALIZED (${countingAttempts(Prisma.sql`a.exam_id IN (SELECT exam_id FROM watched)`)})
    SELECT DISTINCT w.id FROM watched w
    LEFT JOIN counting a ON a.exam_id = w.exam_id AND a.student_id = w.student_id
    LEFT JOIN LATERAL (
      SELECT d.attempt_id, d.total, d.decided_at FROM exam_result_decisions d
      WHERE d.enrollment_id = w.id AND d.exam_id = w.exam_id AND (d.kind = 'KEPT' OR NOT w.admin)
      ORDER BY d.number DESC LIMIT 1
    ) d ON true
    WHERE w.moved OR (
      (a.id IS NOT NULL OR NOT w.admin)
      AND (d.decided_at IS NULL OR d.attempt_id IS DISTINCT FROM a.id OR d.total <> w.total OR w.corrected_at >= d.decided_at)
    )
    ORDER BY w.id`
  return (await factsOf(tx, rows.map(({ id }) => id), now)).flatMap(pendingResults)
}
