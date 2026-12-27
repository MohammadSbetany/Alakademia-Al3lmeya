import { Prisma } from '@/generated/prisma/client'
import type { Semester } from '@/generated/prisma/enums'
import type { ClassSummary } from '@/lib/academics'
import type { EnrollmentFact } from '@/lib/grades'
import { examReleases, isReleased } from './exam-release'

// Released midterms and finals, for admin. This file reads answer_keys, so no file for students may import it.
// "Released" is isReleased() of question-bank-exams, inside every query (6.4)

type Tx = Prisma.TransactionClient
const uuids = (list: string[]) => Prisma.sql`${list}::uuid[]`

export type ReadyType = 'MIDTERM' | 'FINAL'
export type ReadyExam = {
  id: string; type: ReadyType; offeringId: string; subject: string; semester: Semester; startDate: string; endDate: string
  shuffled: boolean; correctedAt: Date | null; releasedAt: Date
  /** 1.8: students whose makeup exam has not ended */
  openMakeups: number
}
export type ReadyFilter = { classId?: string; subjectId?: string; type?: ReadyType }

/** 1.3: the classes that an offering serves, and the other ones through which a student takes it */
const servedBy = Prisma.sql`SELECT cs.offering_id, cs.class_id, true AS serves FROM class_subjects cs WHERE cs.removed_at IS NULL`
const takenWith = Prisma.sql`SELECT n.offering_id, m.class_id, false AS serves FROM enrollments n JOIN class_memberships m ON m.id = n.membership_id
  WHERE n.ended_on IS NULL AND m.mistake_action_id IS NULL`

const READY = Prisma.sql`exams e JOIN offerings o ON o.id = e.offering_id JOIN subjects s ON s.id = o.subject_id JOIN academic_years y ON y.id = o.academic_year_id`
const ready = (f: ReadyFilter, now: Date, examIds: string[] | null = null) => Prisma.sql`e.type IN ('MIDTERM', 'FINAL') AND ${isReleased(now)}
  AND (${examIds}::uuid[] IS NULL OR e.id = ANY(${examIds}::uuid[])) AND (${f.subjectId ?? null}::uuid IS NULL OR o.subject_id = ${f.subjectId ?? null}::uuid)
  AND (${f.type ?? null}::text IS NULL OR e.type::text = ${f.type ?? null}::text)
  AND (${f.classId ?? null}::uuid IS NULL OR EXISTS (${servedBy} AND cs.offering_id = o.id AND cs.class_id = ${f.classId ?? null}::uuid)
    OR EXISTS (${takenWith} AND n.offering_id = o.id AND m.class_id = ${f.classId ?? null}::uuid))`

export async function countReady(tx: Tx, f: ReadyFilter, now: Date): Promise<number> {
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM ${READY} WHERE ${ready(f, now)}`
  return total
}

/** 1.1: the exam that ended last comes first */
export async function findReady(tx: Tx, f: ReadyFilter, now: Date, at: { skip: number; take: number } | { examIds: string[] }): Promise<ReadyExam[]> {
  const only = 'examIds' in at ? at.examIds : null, { skip, take } = 'examIds' in at ? { skip: 0, take: at.examIds.length } : at
  const rows = await tx.$queryRaw<Omit<ReadyExam, 'releasedAt'>[]>`
    SELECT e.id, e.type::text, o.id AS "offeringId", s.name AS subject, o.semester::text, y.start_date::text AS "startDate", y.end_date::text AS "endDate",
      e.shuffle_questions OR e.shuffle_options AS shuffled, e.corrected_at AS "correctedAt",
      (SELECT count(DISTINCT m.student_id)::int FROM exam_makeups m WHERE m.exam_id = e.id AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz) AS "openMakeups"
    FROM ${READY} WHERE ${ready(f, now, only)} ORDER BY e.ends_at DESC, e.id LIMIT ${take} OFFSET ${skip}`
  const releases = await examReleases(tx, rows.map((r) => r.id), now)
  return rows.map((r) => ({ ...r, releasedAt: releases.get(r.id)!.at! }))
}

export type ReadyClass = { /** The offering serves it, not only one of its students */ serves: boolean; offeringId: string; id: string; name: string; studyYear: ClassSummary['studyYear']; yearId: string; startDate: string; endDate: string }
export function findReadyClasses(tx: Tx, offeringIds: string[]): Promise<ReadyClass[]> {
  return tx.$queryRaw<ReadyClass[]>`
    SELECT x.offering_id AS "offeringId", c.id, c.name, bool_or(x.serves) AS serves, c.study_year AS "studyYear", y.id AS "yearId", y.start_date::text AS "startDate", y.end_date::text AS "endDate"
    FROM (${servedBy} AND cs.offering_id = ANY(${uuids(offeringIds)}) UNION ${takenWith} AND n.offering_id = ANY(${uuids(offeringIds)})) x
    JOIN classes c ON c.id = x.class_id JOIN academic_years y ON y.id = c.academic_year_id
    GROUP BY x.offering_id, c.id, y.id ORDER BY c.study_year, c.name, c.id`
}

export type ReadyStudent = { enrollmentId: string; offeringId: string; classId: string; name: string }
/** 2.1, 2.5 to 2.7, 2.9: the class is the one of the membership, so a transferred student is only in the new class */
export function findReadyStudents(tx: Tx, offeringIds: string[], classId: string | null): Promise<ReadyStudent[]> {
  return tx.$queryRaw<ReadyStudent[]>`
    SELECT n.id AS "enrollmentId", n.offering_id AS "offeringId", m.class_id AS "classId", u.full_name AS name
    FROM enrollments n JOIN class_memberships m ON m.id = n.membership_id JOIN users u ON u.id = n.student_id
    WHERE n.offering_id = ANY(${uuids(offeringIds)}) AND n.ended_on IS NULL AND m.mistake_action_id IS NULL AND u.deactivated_at IS NULL
      AND (${classId}::uuid IS NULL OR m.class_id = ${classId}::uuid)`
}

/** 5.4: when admin last changed the grade itself, or when the makeup exam of the counting attempt ended. `corrected_at` is the third way */
export async function lastGradeChanges(tx: Tx, examIds: string[], enrollmentIds: string[]): Promise<Map<string, Date>> {
  const rows = await tx.$queryRaw<{ enrollmentId: string; examId: string; at: Date }[]>`
    SELECT x.enrollment_id AS "enrollmentId", x.exam_id AS "examId", max(x.at) AS at FROM (
      SELECT g.enrollment_id, g.exam_id, g.saved_at AS at FROM entered_grades g WHERE g.exam_id = ANY(${uuids(examIds)}) AND g.enrollment_id = ANY(${uuids(enrollmentIds)})
      UNION ALL
      -- The first row only writes down the result that was there already. A later one counts when it has another result
      SELECT d.enrollment_id, d.exam_id, d.decided_at FROM (
        SELECT d.*, lag(ROW(d.points, d.total, d.attempt_id)) OVER w AS before, lag(d.id) OVER w AS earlier FROM exam_result_decisions d
        WHERE d.kind = 'USED' AND d.exam_id = ANY(${uuids(examIds)}) AND d.enrollment_id = ANY(${uuids(enrollmentIds)}) WINDOW w AS (PARTITION BY d.enrollment_id, d.exam_id ORDER BY d.number)) d
      WHERE d.earlier IS NOT NULL AND ROW(d.points, d.total, d.attempt_id) IS DISTINCT FROM d.before
      UNION ALL
      SELECT n.id, m.exam_id, m.ends_at FROM enrollments n JOIN exam_makeups m ON m.student_id = n.student_id JOIN exam_attempts a ON a.makeup_id = m.id
      WHERE n.id = ANY(${uuids(enrollmentIds)}) AND m.exam_id = ANY(${uuids(examIds)}) AND m.withdrawn_at IS NULL
    ) x GROUP BY x.enrollment_id, x.exam_id`
  return new Map(rows.map((r) => [`${r.examId} ${r.enrollmentId}`, r.at]))
}

/** 5.4 for a grade that came with a transfer: the latest change, correction or release of the same exam in the old enrollments */
export async function changesOfMovedGrades(tx: Tx, exams: ReadyExam[], facts: EnrollmentFact[], now: Date): Promise<Map<string, Date>> {
  const pairs = exams.flatMap((exam) => facts.filter((e) => e.offering.id === exam.offeringId).flatMap((e) => {
    const found: { key: string; examId: string; enrollmentId: string }[] = []
    for (let old = e.transferredFrom; old; old = old.transferredFrom) {
      const same = old.offering.exams.find((x) => x.type === exam.type)
      if (same) found.push({ key: `${exam.id} ${e.id}`, examId: same.id, enrollmentId: old.id })
    }
    return found
  }))
  const last = new Map<string, Date>()
  if (pairs.length === 0) return last
  const examIds = [...new Set(pairs.map((p) => p.examId))]
  const changes = await lastGradeChanges(tx, examIds, pairs.map((p) => p.enrollmentId)), releases = await examReleases(tx, examIds, now)
  const corrected = new Map((await tx.exam.findMany({ where: { id: { in: examIds } }, select: { id: true, correctedAt: true } })).map((x) => [x.id, x.correctedAt]))
  for (const { key, examId, enrollmentId } of pairs) {
    const release = releases.get(examId)
    for (const at of [changes.get(`${examId} ${enrollmentId}`), corrected.get(examId), release?.released ? release.at : null]) {
      if (at && at <= now && at > (last.get(key) ?? 0)) last.set(key, at)
    }
  }
  return last
}

/**
 * Which content the answers PDF of each exam has: the IDs and versions of its questions in their order. A version never
 * changes (question-bank-exams 2.1), so two equal texts here mean two equal lists of questions, options and answers
 */
export async function answerVersions(tx: Tx, examIds: string[]): Promise<Map<string, string>> {
  const rows = await tx.$queryRaw<{ id: string; versions: string }[]>`
    SELECT q.exam_id AS id, md5(string_agg(q.question_id::text || ':' || q.version, ',' ORDER BY q.position, q.id)) AS versions
    FROM exam_questions q WHERE q.exam_id = ANY(${uuids(examIds)}) AND q.state = 'IN' GROUP BY q.exam_id`
  return new Map(rows.map((r) => [r.id, r.versions]))
}

/** 4.2. The place of the correct option, not its key */
export function findAnswers(tx: Tx, examId: string, now: Date): Promise<{ text: string; options: string[]; correct: number }[]> {
  return tx.$queryRaw`
    SELECT v.text, v.options, array_position(v.option_keys, k.correct_key) - 1 AS correct
    FROM exam_questions q JOIN exams e ON e.id = q.exam_id JOIN question_versions v ON v.question_id = q.question_id AND v.number = q.version
    JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version
    WHERE e.id = ${examId}::uuid AND q.state = 'IN' AND e.type IN ('MIDTERM', 'FINAL') AND ${isReleased(now)} ORDER BY q.position, q.id`
}

type Choice = { id: string; name: string }
/** 1.4: only what has a ready exam, so the lists also say nothing about other exams (1.7) */
export async function readyChoices(tx: Tx, now: Date): Promise<{ classes: Omit<ReadyClass, 'offeringId' | 'serves'>[]; subjects: Choice[] }> {
  const offerings = Prisma.sql`SELECT e.offering_id FROM exams e WHERE e.type IN ('MIDTERM', 'FINAL') AND ${isReleased(now)}`
  return {
    classes: await tx.$queryRaw`
      SELECT c.id, c.name, c.study_year AS "studyYear", y.id AS "yearId", y.start_date::text AS "startDate", y.end_date::text AS "endDate"
      FROM classes c JOIN academic_years y ON y.id = c.academic_year_id
      WHERE c.id IN (SELECT x.class_id FROM (${servedBy} AND cs.offering_id IN (${offerings}) UNION ${takenWith} AND n.offering_id IN (${offerings})) x)
      ORDER BY y.start_date DESC, c.study_year, c.name, c.id`,
    subjects: await tx.$queryRaw`SELECT s.id, s.name FROM subjects s WHERE s.id IN (SELECT o.subject_id FROM offerings o WHERE o.id IN (${offerings})) ORDER BY s.name, s.id`,
  }
}

/** For the two messages of 6.5. Admin only */
export async function isMidtermOrFinal(tx: Tx, examId: string): Promise<boolean> {
  return (await tx.exam.count({ where: { id: examId, type: { in: ['MIDTERM', 'FINAL'] } } })) === 1
}
