import { Prisma } from '@/generated/prisma/client'
import { hebronDay } from '@/lib/academics/calendar'
import {
  isReady, mainSituation, pendingResults, subjectOnlyChanges, type EnrollmentFact, type Failed, type PendingResult,
} from '@/lib/grades'
import { loadStudents } from './academic-state'
import { countingAttempts, pointsOf, TOTAL } from './exam-points'
import { resultsByHand } from './grade-changes'
import { isTransferredTo, loadFacts, loadStudentFacts } from './grade-facts'

// The lists of admin (13.6). SQL finds a small number of candidates and never leaves one out. The pure functions decide,
// so each rule of a grade is written once. They hold hidden results too: only for pages of admin

type Tx = Prisma.TransactionClient

/** In pieces, so one query never gets all enrollments of many years */
export async function factsOf(tx: Tx, ids: string[], now: Date): Promise<EnrollmentFact[]> {
  const found: EnrollmentFact[] = []
  for (let i = 0; i < ids.length; i += 2000) found.push(...(await loadFacts(tx, ids.slice(i, i + 2000), now)))
  return found
}

/**
 * 6.2 and 6.3: the enrollments that admin can release. Candidates: no release, and an activities grade where activities count.
 * After a transfer it can come from the old class
 */
export async function readyEnrollments(tx: Tx, now: Date): Promise<EnrollmentFact[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT e.id FROM enrollments e
    JOIN class_memberships m ON m.id = e.membership_id
    JOIN offerings o ON o.id = e.offering_id
    WHERE e.ended_on IS NULL AND m.mistake_action_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM grade_releases r WHERE r.enrollment_id = e.id AND r.ended_at IS NULL)
      AND (o.activities_percentage = 0 OR e.transferred_from_id IS NOT NULL OR (
        SELECT g.value FROM entered_grades g WHERE g.enrollment_id = e.id AND g.exam_id IS NULL ORDER BY g.number DESC LIMIT 1
      ) IS NOT NULL)
    ORDER BY e.id`
  return (await factsOf(tx, rows.map(({ id }) => id), now)).filter((e) => isReady(e))
}

/**
 * 7.5: the enrollments that can have a result that waits for a decision of admin. A result has the points of the last decision about it,
 * unless the student has another attempt now, or the exam was corrected afterwards or has other points in total. After a correction
 * most students have the same points as before, so these are counted here. A moved grade can change with the old class, so it always
 * is one. The old enrollment of a transfer still has its own results.
 * The last decisions are read once for all, not for each result: after some years these are tens of thousands
 */
export async function waitingCandidates(tx: Tx): Promise<string[]> {
  const lastDecisions = (admin: boolean) => Prisma.sql`(
    SELECT DISTINCT ON (enrollment_id, exam_id) ${admin}::boolean AS admin, enrollment_id, exam_id, attempt_id, points, total, decided_at
    FROM exam_result_decisions ${admin ? Prisma.sql`WHERE kind = 'KEPT'` : Prisma.empty} ORDER BY enrollment_id, exam_id, number DESC)`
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
    counting AS MATERIALIZED (${countingAttempts(Prisma.sql`a.exam_id IN (SELECT exam_id FROM watched)`, Prisma.sql`a.id, a.exam_id, a.student_id`)}),
    decisions AS MATERIALIZED (${lastDecisions(false)} UNION ALL ${lastDecisions(true)}),
    compared AS MATERIALIZED (
      SELECT w.id, w.moved, a.id AS attempt_id, d.points,
        d.decided_at IS NULL OR d.attempt_id IS DISTINCT FROM a.id OR d.total <> w.total AS other,
        w.corrected_at >= d.decided_at AS corrected
      FROM watched w
      LEFT JOIN counting a ON a.exam_id = w.exam_id AND a.student_id = w.student_id
      LEFT JOIN decisions d ON d.enrollment_id = w.id AND d.exam_id = w.exam_id AND d.admin = w.admin
      WHERE w.moved OR a.id IS NOT NULL OR NOT w.admin
    ),
    points AS MATERIALIZED (${pointsOf(Prisma.sql`SELECT attempt_id FROM compared WHERE corrected AND NOT other AND NOT moved`)})
    SELECT DISTINCT c.id FROM compared c LEFT JOIN points p ON p.attempt_id = c.attempt_id
    WHERE c.moved OR c.other OR (c.corrected AND c.points <> COALESCE(p.points, 0))
    ORDER BY c.id`
  return rows.map(({ id }) => id)
}

/** 7.5: results of exams that wait for a decision of admin */
export const waitingResults = async (tx: Tx, now: Date): Promise<PendingResult[]> =>
  (await factsOf(tx, await waitingCandidates(tx), now)).flatMap(pendingResults)

export type UndecidedStudent = {
  studentId: string; name: string
  /** The main class without a result. When only a result of single subjects is missing or wrong, the class of these */
  class: { id: string; name: string }; membershipId: string
  /** The subjects whose counting grade is not passed. Empty when `automaticFailed` is the only reason */
  failed: Failed[]
  /** 10.12: an automatic result is missing or wrong, so admin can try it again */
  automaticFailed: boolean
}

/**
 * 10.6 and 10.12: the students who wait for a decision of admin, by name. Candidates: an open main class, everything released
 * in its academic year, with a subject of semester 2 in this class. Or single subjects whose result admin did not record:
 * everybody who ever repeated a subject, so of those it reads only these subjects and not all years.
 * `among`: only these students
 */
export async function waitingForResult(tx: Tx, now: Date, among?: string[]): Promise<UndecidedStudent[]> {
  const rows = await tx.$queryRaw<{ id: string; complete: boolean }[]>`
    WITH open AS (
      SELECT m.id, m.student_id, c.academic_year_id FROM class_memberships m JOIN classes c ON c.id = m.class_id
      WHERE m.kind = 'MAIN' AND m.ended_on IS NULL AND m.result IS NULL AND m.mistake_action_id IS NULL
    ),
    complete AS (
      SELECT w.student_id FROM open w
      JOIN enrollments e ON e.student_id = w.student_id AND e.ended_on IS NULL
      JOIN class_memberships m ON m.id = e.membership_id AND m.mistake_action_id IS NULL
      JOIN offerings o ON o.id = e.offering_id AND o.academic_year_id = w.academic_year_id
      LEFT JOIN grade_releases r ON r.enrollment_id = e.id AND r.ended_at IS NULL
      GROUP BY w.student_id HAVING bool_and(r.id IS NOT NULL) AND bool_or(e.membership_id = w.id AND o.semester = 'SECOND')
    ),
    singles AS (
      SELECT m.student_id FROM class_memberships m LEFT JOIN student_actions a ON a.id = m.result_action_id
      WHERE m.kind = 'SUBJECT_ONLY' AND m.ended_on IS NULL AND m.mistake_action_id IS NULL AND a.recorded_by_id IS NULL
        AND (m.result IS NOT NULL OR EXISTS (
          SELECT 1 FROM enrollments e JOIN grade_releases r ON r.enrollment_id = e.id AND r.ended_at IS NULL WHERE e.membership_id = m.id
        ))
    )
    SELECT u.id, u.id IN (SELECT student_id FROM complete) AS complete FROM users u
    WHERE u.id IN (SELECT student_id FROM complete UNION ALL SELECT student_id FROM singles)
      ${among ? Prisma.sql`AND u.id = ANY(${among}::uuid[])` : Prisma.empty}
    ORDER BY u.full_name, u.id`
  const found: UndecidedStudent[] = []
  for (let i = 0; i < rows.length; i += 300) {
    const piece = rows.slice(i, i + 300)
    const ids = piece.map(({ id }) => id)
    const states = await loadStudents(tx, ids)
    const singles = piece.filter((row) => !row.complete).flatMap(({ id }) => {
      const { memberships, enrollments } = states.get(id)!
      const single = new Set(memberships.filter((m) => m.kind === 'SUBJECT_ONLY').map((m) => m.id))
      return enrollments.filter((e) => single.has(e.membershipId)).map((e) => e.id)
    })
    const complete = piece.filter((row) => row.complete).map(({ id }) => id)
    const loaded = [...(await loadStudentFacts(tx, complete, now)), ...(await loadFacts(tx, singles, now))]
    const facts = Map.groupBy(loaded, (f) => f.studentId)
    const byHand = await resultsByHand(tx, ids)
    for (const { id, complete: isComplete } of piece) {
      const [s, own] = [states.get(id)!, facts.get(id) ?? []]
      const main = isComplete ? mainSituation(s, own, hebronDay(now)) : { state: 'NOT_YET' as const }
      const [single] = subjectOnlyChanges(s, own, byHand)
      const membership = main.state === 'NOT_YET' ? s.memberships.find((m) => m.id === single?.membershipId) : main.membership
      if (!membership) continue
      found.push({
        studentId: id, name: s.name, class: { id: membership.class.id, name: membership.class.name }, membershipId: membership.id,
        failed: main.state === 'WAITS' ? main.failed : [], automaticFailed: main.state === 'PASSED' || single !== undefined,
      })
    }
  }
  return found
}
