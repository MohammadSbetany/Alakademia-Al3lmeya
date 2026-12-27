import type { Prisma } from '@/generated/prisma/client'
import type { Day } from '@/lib/academics/calendar'
import { loadStudents } from '@/lib/academics/state'
import { resultsByHand } from '@/lib/grades/automatic'
import { mainSituation, subjectOnlyChanges, type Failed } from '@/lib/grades/situation'
import { isReady, pendingResults, type EnrollmentFact, type PendingResult } from '@/lib/grades/subject'
import { loadFacts, loadStudentFacts } from './grade-facts'

// The three lists of admin and their numbers on the dashboard (13.6). SQL finds a small number of candidates and never leaves one out;
// the pure functions decide. So a rule of a grade is written once

type Tx = Prisma.TransactionClient
const ids = (rows: { id: string }[]) => rows.map((r) => r.id)
/** Facts for many enrollments, in pieces, so one query never gets thousands of parameters' worth of rows */
async function inPieces<T>(all: string[], size: number, load: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const found: T[] = []
  for (let i = 0; i < all.length; i += size) found.push(...await load(all.slice(i, i + size)))
  return found
}

/** 6.2: enrollments without a release that have an activities grade, where activities count */
export async function readyEnrollments(tx: Tx, now: Date): Promise<EnrollmentFact[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT e.id FROM enrollments e JOIN class_memberships m ON m.id = e.membership_id JOIN offerings o ON o.id = e.offering_id
    WHERE e.ended_on IS NULL AND m.mistake_action_id IS NULL AND NOT EXISTS (SELECT 1 FROM grade_releases r WHERE r.enrollment_id = e.id AND r.ended_at IS NULL)
      AND (o.activities_percentage = 0 OR e.transferred_from_id IS NOT NULL
        OR (SELECT g.value FROM entered_grades g WHERE g.enrollment_id = e.id AND g.exam_id IS NULL ORDER BY g.number DESC LIMIT 1) IS NOT NULL)`
  return (await inPieces(ids(rows), 2000, (part) => loadFacts(tx, part, now))).filter((e) => isReady(e))
}

/**
 * 7.5. Candidates: a final grade or an admin grade, and an exam that has an attempt which the last decision does not name,
 * or was corrected, or lost its attempt, after that decision. A moved grade can change with the old enrollment, so it is always looked at
 */
export async function waitingResults(tx: Tx, now: Date): Promise<PendingResult[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    WITH last AS (
      SELECT DISTINCT ON (enrollment_id, exam_id) enrollment_id, exam_id, value, saved_at FROM entered_grades WHERE exam_id IS NOT NULL ORDER BY enrollment_id, exam_id, number DESC),
    watched AS (
      SELECT e.id, e.student_id, x.id AS exam_id, x.corrected_at, e.transferred_from_id IS NOT NULL AS moved, l.value IS NOT NULL AS admin
      FROM enrollments e JOIN class_memberships m ON m.id = e.membership_id JOIN exams x ON x.offering_id = e.offering_id AND x.type <> 'DEMO' AND x.cancelled_at IS NULL
      LEFT JOIN last l ON l.enrollment_id = e.id AND l.exam_id = x.id
      WHERE e.ended_on IS NULL AND m.mistake_action_id IS NULL
        AND (l.value IS NOT NULL OR EXISTS (SELECT 1 FROM grade_releases r WHERE r.enrollment_id = e.id AND r.ended_at IS NULL)))
    SELECT DISTINCT w.id FROM watched w
    LEFT JOIN LATERAL (SELECT a.id FROM exam_attempts a LEFT JOIN exam_makeups k ON k.id = a.makeup_id
      WHERE a.exam_id = w.exam_id AND a.student_id = w.student_id AND k.withdrawn_at IS NULL ORDER BY a.started_at DESC LIMIT 1) a ON true
    LEFT JOIN LATERAL (SELECT d.attempt_id, d.decided_at FROM exam_result_decisions d WHERE d.enrollment_id = w.id AND d.exam_id = w.exam_id
      AND (NOT w.admin OR d.kind = 'KEPT') ORDER BY d.number DESC LIMIT 1) d ON true
    WHERE w.moved OR (w.admin AND a.id IS NULL) IS FALSE AND (d.decided_at IS NULL OR d.attempt_id IS DISTINCT FROM a.id OR w.corrected_at >= d.decided_at)`
  return (await inPieces(ids(rows), 2000, (part) => loadFacts(tx, part, now))).flatMap(pendingResults)
}

export type WaitingStudent = { studentId: string; name: string; className: string | null; failed: Failed[]; /** 10.12: a result or its change is missing, although nothing is missing for it */ automaticFailed: boolean }
/**
 * 10.6 and 10.12. Candidates: an open main class, a released subject of semester 2 in it, and nothing unreleased in that academic year.
 * And every student with single subjects, because their result can also be wrong after a change. These are few
 */
export async function waitingForResult(tx: Tx, now: Date, today: Day): Promise<WaitingStudent[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    WITH open AS (SELECT m.id, m.student_id, c.academic_year_id FROM class_memberships m JOIN classes c ON c.id = m.class_id
      WHERE m.kind = 'MAIN' AND m.ended_on IS NULL AND m.result IS NULL AND m.mistake_action_id IS NULL),
    subjects AS (SELECT w.student_id, e.membership_id = w.id AND o.semester = 'SECOND' AS second,
        EXISTS (SELECT 1 FROM grade_releases r WHERE r.enrollment_id = e.id AND r.ended_at IS NULL) AS released
      FROM open w JOIN enrollments e ON e.student_id = w.student_id AND e.ended_on IS NULL JOIN class_memberships m ON m.id = e.membership_id AND m.mistake_action_id IS NULL
      JOIN offerings o ON o.id = e.offering_id AND o.academic_year_id = w.academic_year_id)
    SELECT student_id AS id FROM subjects GROUP BY student_id HAVING bool_and(released) AND bool_or(second)
    UNION SELECT m.student_id FROM class_memberships m LEFT JOIN student_actions a ON a.id = m.result_action_id
      WHERE m.kind = 'SUBJECT_ONLY' AND m.ended_on IS NULL AND m.mistake_action_id IS NULL AND a.recorded_by_id IS NULL`
  return inPieces(ids(rows), 300, async (part) => {
    const states = await loadStudents(tx, part), facts = Map.groupBy(await loadStudentFacts(tx, part, now), (f) => f.studentId), byHand = await resultsByHand(tx, part)
    return part.flatMap((id): WaitingStudent[] => {
      const s = states.get(id)!, mine = facts.get(id) ?? [], x = mainSituation(s, mine, today)
      const automaticFailed = x.state === 'PASSED' || subjectOnlyChanges(s, mine, byHand).length > 0
      if (x.state !== 'WAITS' && !automaticFailed) return []
      return [{ studentId: id, name: s.name, className: x.state === 'NOT_YET' ? null : x.membership.class.name, failed: x.state === 'WAITS' ? x.failed : [], automaticFailed }]
    })
  })
}
