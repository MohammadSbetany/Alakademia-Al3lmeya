import { Prisma } from '@/generated/prisma/client'
import type { EndKind, ExamType, Semester } from '@/generated/prisma/enums'
import { fromColumn, hebronEndDay } from '@/lib/academics/calendar'
import { yearName } from '@/lib/academics/rules'
import {
  ACTIVITIES, decimal, type Decision, type EnrollmentFact, type Entered, type ExamFact, type OfferingFact, type ResultFact,
} from '@/lib/grades'
import { examResultsOf } from './exam-points'
import { isReleased } from './exam-release'

type Tx = Prisma.TransactionClient
const uuids = (list: string[]) => Prisma.sql`${list}::uuid[]`

type EnrollmentRow = {
  id: string; studentId: string; offeringId: string; membershipId: string; classId: string; className: string
  startedOn: Date; endedOn: Date | null; endKind: EndKind | null; mistake: boolean; createdAt: Date
  transferredFromId: string | null; transferredTo: boolean; releasedAt: Date | null; openMakeups: string[]
}
type EnteredRow = {
  enrollmentId: string; examId: string | null; number: number; value: string | null; outOf: string; savedAt: Date; savedById: string
}
type DecisionRow = {
  enrollmentId: string; examId: string; kind: 'USED' | 'KEPT'; attemptId: string | null; movedFromId: string | null
  points: string; total: string; number: number
}

/**
 * `e` takes the grades of `o` (8.1). An undone transfer keeps its link in the database, but `o` is open again or ended with
 * another action. Then nothing moves: a hidden grade of `o` would otherwise show in the class that the student left (8.7, 8.9)
 */
const takesFrom = Prisma.sql`o.id = e.transferred_from_id AND o.end_action_id = e.start_action_id`

/** `e` ended with a transfer that took its grades along, and that was not undone */
export const isTransferredTo = Prisma.sql`EXISTS (
  SELECT 1 FROM enrollments n JOIN class_memberships nm ON nm.id = n.membership_id
  WHERE n.transferred_from_id = e.id AND n.start_action_id = e.end_action_id AND nm.mistake_action_id IS NULL
)`

/** The values of each enrollment, by the part of the grade */
function byEnrollment<Row extends { enrollmentId: string }, T>(rows: Row[], entry: (row: Row) => [string, T]) {
  const all = new Map<string, Map<string, T>>()
  for (const row of rows) {
    const own = all.get(row.enrollmentId) ?? new Map<string, T>()
    all.set(row.enrollmentId, own.set(...entry(row)))
  }
  return (id: string) => all.get(id) ?? new Map<string, T>()
}

/**
 * Everything that the grades of these enrollments depend on, also the old enrollments of a transfer. In the order of the IDs.
 * A fixed number of queries. It holds hidden results too: only student-view.ts decides what a student gets
 */
export async function loadFacts(tx: Tx, enrollmentIds: string[], now: Date): Promise<EnrollmentFact[]> {
  const rows = await tx.$queryRaw<EnrollmentRow[]>`
    WITH RECURSIVE wanted (id) AS (
      SELECT unnest(${uuids(enrollmentIds)})
      UNION SELECT o.id FROM wanted w JOIN enrollments e ON e.id = w.id JOIN enrollments o ON ${takesFrom}
    )
    SELECT e.id, e.student_id AS "studentId", e.offering_id AS "offeringId", e.membership_id AS "membershipId",
      m.class_id AS "classId", c.name AS "className", e.started_on AS "startedOn", e.ended_on AS "endedOn", e.end_kind AS "endKind",
      m.mistake_action_id IS NOT NULL AS mistake, e.created_at AS "createdAt", o.id AS "transferredFromId",
      r.released_at AS "releasedAt",
      ${isTransferredTo} AS "transferredTo",
      ARRAY(
        SELECT DISTINCT k.exam_id::text FROM exam_makeups k JOIN exams x ON x.id = k.exam_id
        WHERE k.student_id = e.student_id AND x.offering_id = e.offering_id AND k.withdrawn_at IS NULL AND k.ends_at > ${now}::timestamptz
      ) AS "openMakeups"
    FROM wanted w JOIN enrollments e ON e.id = w.id LEFT JOIN enrollments o ON ${takesFrom}
    JOIN class_memberships m ON m.id = e.membership_id JOIN classes c ON c.id = m.class_id
    LEFT JOIN grade_releases r ON r.enrollment_id = e.id AND r.ended_at IS NULL`
  const ids = uuids(rows.map((r) => r.id))
  const offerings = await loadOfferings(tx, [...new Set(rows.map((r) => r.offeringId))], now)
  const pairs = rows.flatMap((r) => offerings.get(r.offeringId)!.exams.map((x) => ({ examId: x.id, studentId: r.studentId })))
  const results = new Map((await examResultsOf(tx, pairs, now)).map((r) => [`${r.examId} ${r.studentId}`, r]))
  // Of each part the last entry counts, also when it took the grade away
  const enteredRows = await tx.$queryRaw<EnteredRow[]>`
    SELECT DISTINCT ON (enrollment_id, exam_id) enrollment_id AS "enrollmentId", exam_id AS "examId", number,
      value::text, out_of::text AS "outOf", saved_at AS "savedAt", saved_by_id AS "savedById"
    FROM entered_grades WHERE enrollment_id = ANY(${ids}) ORDER BY enrollment_id, exam_id, number DESC`
  const decisions = await tx.$queryRaw<DecisionRow[]>`
    SELECT DISTINCT ON (enrollment_id, exam_id, kind) enrollment_id AS "enrollmentId", exam_id AS "examId", kind,
      attempt_id AS "attemptId", moved_from_id AS "movedFromId", points::text, total::text, number
    FROM exam_result_decisions WHERE enrollment_id = ANY(${ids}) ORDER BY enrollment_id, exam_id, kind, number DESC`

  const entered = byEnrollment(enteredRows, ({ examId, value, outOf, savedAt, savedById, number }): [string, Entered] => [
    examId ?? ACTIVITIES, { value: value === null ? null : decimal(value), outOf: decimal(outOf), savedAt, savedById, number },
  ])
  const decided = (kind: DecisionRow['kind']) => byEnrollment(
    decisions.filter((d) => d.kind === kind),
    ({ examId, attemptId, movedFromId, points, total, number }): [string, Decision] => [
      examId, { kind, attemptId, movedFromId, points: decimal(points), total: decimal(total), number },
    ]
  )
  const used = decided('USED')
  const kept = decided('KEPT')
  const resultsOf = (offering: OfferingFact, studentId: string) => new Map(offering.exams.map((exam): [string, ResultFact] => {
    const { kind, attemptId, points, total, visible } = results.get(`${exam.id} ${studentId}`)!
    return [exam.id, { kind, attemptId, points: points === null ? null : decimal(points), total: decimal(total), visible }]
  }))

  const facts = new Map(rows.map(({ offeringId, transferredFromId: _, ...r }): [string, EnrollmentFact] => {
    const offering = offerings.get(offeringId)!
    return [r.id, {
      ...r, offering, startedOn: fromColumn(r.startedOn), endedOn: r.endedOn && fromColumn(r.endedOn), transferredFrom: null,
      entered: entered(r.id), used: used(r.id), kept: kept(r.id), results: resultsOf(offering, r.studentId),
    }]
  }))
  for (const { id, transferredFromId } of rows) {
    if (transferredFromId) facts.get(id)!.transferredFrom = facts.get(transferredFromId)!
  }
  return enrollmentIds.flatMap((id) => facts.get(id) ?? [])
}

type OfferingRow = {
  id: string; subjectId: string; subject: string; semester: Semester; yearId: string; yearStart: Date; yearEnd: Date; semesterEnd: Date
  passMark: number; activities: string
}
type ExamRow = {
  id: string; offeringId: string; type: ExamType; name: string | null; percentage: string; published: boolean; released: boolean
  endsAt: Date | null
}

/** Without cancelled and demo exams: they are never a part of a grade */
export async function loadOfferings(tx: Tx, ids: string[], now: Date): Promise<Map<string, OfferingFact>> {
  const rows = await tx.$queryRaw<OfferingRow[]>`
    SELECT o.id, o.subject_id AS "subjectId", s.name AS subject, o.semester, o.academic_year_id AS "yearId", y.start_date AS "yearStart",
      y.end_date AS "yearEnd",      CASE o.semester WHEN 'FIRST' THEN y.semester1_end ELSE y.semester2_end END AS "semesterEnd", y.pass_mark AS "passMark",
      o.activities_percentage::text AS activities
    FROM offerings o JOIN subjects s ON s.id = o.subject_id JOIN academic_years y ON y.id = o.academic_year_id
    WHERE o.id = ANY(${uuids(ids)})`
  const exams = await tx.$queryRaw<ExamRow[]>`
    SELECT e.id, e.offering_id AS "offeringId", e.type, e.name, e.percentage::text, e.published_at IS NOT NULL AS published,
      ${isReleased(now)} AS released, e.ends_at AS "endsAt"
    FROM exams e
    WHERE e.offering_id = ANY(${uuids(ids)}) AND e.type <> 'DEMO' AND e.cancelled_at IS NULL
    ORDER BY array_position(ARRAY['MIDTERM', 'FINAL', 'ADDITIONAL'], e.type::text), e.created_at, e.id`
  const examsOf = (offeringId: string) => exams.filter((x) => x.offeringId === offeringId).map((x): ExamFact => ({
    id: x.id, type: x.type, name: x.name, percentage: decimal(x.percentage), published: x.published, released: x.released,
    endDay: x.endsAt && hebronEndDay(x.endsAt),
  }))
  return new Map(rows.map(({ yearEnd, ...o }) => [o.id, {
    ...o, yearName: yearName({ startDate: fromColumn(o.yearStart), endDate: fromColumn(yearEnd) }), yearStart: fromColumn(o.yearStart), semesterEnd: fromColumn(o.semesterEnd), activities: decimal(o.activities), exams: examsOf(o.id),
  }]))
}

/** All enrollments of these students, for the averages and the year situation */
export async function loadStudentFacts(tx: Tx, studentIds: string[], now: Date): Promise<EnrollmentFact[]> {
  const rows = await tx.enrollment.findMany({
    where: { studentId: { in: studentIds } }, select: { id: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  return loadFacts(tx, rows.map((r) => r.id), now)
}
