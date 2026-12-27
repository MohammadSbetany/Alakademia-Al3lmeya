import { Prisma } from '@/generated/prisma/client'
import type { Semester } from '@/generated/prisma/enums'
import type { StudyYear } from '@/lib/academics'
import type { EnrollmentFact } from '@/lib/grades'
import { examReleases, isReleased } from './exam-release'

// Released midterms and finals, for admin. This file reads answer_keys, so no file for students may import it.
// "Released" is only isReleased() of question-bank-exams (6.4), inside every query that finds an exam, a choice or an
// answer. The other queries get the IDs of exams that were found with it, in the same transaction

type Tx = Prisma.TransactionClient
const uuids = (list: string[]) => Prisma.sql`${list}::uuid[]`

export type ReadyType = 'MIDTERM' | 'FINAL'
export type ReadyExam = {
  id: string; type: ReadyType; offeringId: string; subject: string; semester: Semester
  /** Of the academic year */
  startDate: string; endDate: string
  shuffled: boolean; correctedAt: Date | null; releasedAt: Date
  /** 1.8: students with a makeup exam that has not ended */
  openMakeups: number
}
export type ReadyFilter = { classId?: string; subjectId?: string; type?: ReadyType }

/** 1.3: the classes that an offering serves */
const servedBy = Prisma.sql`
  SELECT cs.offering_id, cs.class_id, true AS serves FROM class_subjects cs WHERE cs.removed_at IS NULL`
/** 1.3: the classes through which a student takes an offering */
const takenWith = Prisma.sql`
  SELECT n.offering_id, m.class_id, false AS serves FROM enrollments n JOIN class_memberships m ON m.id = n.membership_id
  WHERE n.ended_on IS NULL AND m.mistake_action_id IS NULL`

const OFFICIAL = Prisma.sql`e.type IN ('MIDTERM', 'FINAL')`
const READY = Prisma.sql`
  exams e JOIN offerings o ON o.id = e.offering_id JOIN subjects s ON s.id = o.subject_id
  JOIN academic_years y ON y.id = o.academic_year_id`

function ready({ classId, subjectId, type }: ReadyFilter, now: Date, examIds?: string[]) {
  const conditions = [OFFICIAL, isReleased(now)]
  if (examIds) conditions.push(Prisma.sql`e.id = ANY(${uuids(examIds)})`)
  if (subjectId) conditions.push(Prisma.sql`o.subject_id = ${subjectId}::uuid`)
  if (type) conditions.push(Prisma.sql`e.type::text = ${type}`)
  if (classId) {
    conditions.push(Prisma.sql`(
      EXISTS (${servedBy} AND cs.offering_id = o.id AND cs.class_id = ${classId}::uuid)
      OR EXISTS (${takenWith} AND n.offering_id = o.id AND m.class_id = ${classId}::uuid))`)
  }
  return Prisma.join(conditions, ' AND ')
}

export async function countReady(tx: Tx, filter: ReadyFilter, now: Date): Promise<number> {
  const [{ total }] = await tx.$queryRaw<{ total: number }[]>`
    SELECT count(*)::int AS total FROM ${READY} WHERE ${ready(filter, now)}`
  return total
}

/** 1.1: the exam that ended last comes first. One page, or these exams */
export async function findReady(
  tx: Tx, filter: ReadyFilter, now: Date, at: { skip: number; take: number } | { examIds: string[] }
): Promise<ReadyExam[]> {
  const examIds = 'examIds' in at ? at.examIds : undefined
  const part = 'examIds' in at ? Prisma.empty : Prisma.sql`LIMIT ${at.take} OFFSET ${at.skip}`
  const rows = await tx.$queryRaw<Omit<ReadyExam, 'releasedAt'>[]>`
    SELECT e.id, e.type::text, o.id AS "offeringId", s.name AS subject, o.semester::text,
      y.start_date::text AS "startDate", y.end_date::text AS "endDate",
      e.shuffle_questions OR e.shuffle_options AS shuffled, e.corrected_at AS "correctedAt",
      (
        SELECT count(DISTINCT m.student_id)::int FROM exam_makeups m
        WHERE m.exam_id = e.id AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz
      ) AS "openMakeups"
    FROM ${READY} WHERE ${ready(filter, now, examIds)} ORDER BY e.ends_at DESC, e.id ${part}`
  const releases = await examReleases(tx, rows.map((row) => row.id), now)
  return rows.map((row) => ({ ...row, releasedAt: releases.get(row.id)!.at! }))
}

export type ReadyClass = {
  id: string; name: string; studyYear: StudyYear
  /** The academic year with its dates */
  yearId: string; startDate: string; endDate: string
}
export type OfferingClass = ReadyClass & {
  offeringId: string
  /** The offering serves it. False: only one of its students takes the offering */
  serves: boolean
}
const CLASS = Prisma.sql`
  c.id, c.name, c.study_year AS "studyYear", y.id AS "yearId", y.start_date::text AS "startDate", y.end_date::text AS "endDate"`

/** One flat UNION: a subquery for each class took a hundred times longer */
export function findReadyClasses(tx: Tx, offeringIds: string[]): Promise<OfferingClass[]> {
  const ids = uuids(offeringIds)
  return tx.$queryRaw<OfferingClass[]>`
    SELECT x.offering_id AS "offeringId", bool_or(x.serves) AS serves, ${CLASS}
    FROM (${servedBy} AND cs.offering_id = ANY(${ids}) UNION ${takenWith} AND n.offering_id = ANY(${ids})) x
    JOIN classes c ON c.id = x.class_id JOIN academic_years y ON y.id = c.academic_year_id
    GROUP BY x.offering_id, c.id, y.id ORDER BY c.study_year, c.name, c.id`
}

export type ReadyStudent = { enrollmentId: string; offeringId: string; classId: string; name: string }

/** 2.1 and 2.5 to 2.7. The class is the one of the membership, so a transferred student is only in the new class */
export function findReadyStudents(tx: Tx, offeringIds: string[], classId: string | null): Promise<ReadyStudent[]> {
  return tx.$queryRaw<ReadyStudent[]>`
    SELECT n.id AS "enrollmentId", n.offering_id AS "offeringId", m.class_id AS "classId", u.full_name AS name
    FROM enrollments n JOIN class_memberships m ON m.id = n.membership_id JOIN users u ON u.id = n.student_id
    WHERE n.offering_id = ANY(${uuids(offeringIds)}) AND n.ended_on IS NULL AND m.mistake_action_id IS NULL
      AND u.deactivated_at IS NULL AND (${classId}::uuid IS NULL OR m.class_id = ${classId}::uuid)`
}

/** For the maps of the changes below */
export const gradeKey = (examId: string, enrollmentId: string) => `${examId} ${enrollmentId}`

/**
 * 5.4: when the grade of each student in each exam changed last: by admin, or by a makeup exam that replaced the result.
 * Also changes before the release. The caller compares, and adds the corrections of the exam
 */
export async function lastGradeChanges(tx: Tx, examIds: string[], enrollmentIds: string[]): Promise<Map<string, Date>> {
  const [exams, enrollments] = [uuids(examIds), uuids(enrollmentIds)]
  const rows = await tx.$queryRaw<{ enrollmentId: string; examId: string; at: Date }[]>`
    SELECT x.enrollment_id AS "enrollmentId", x.exam_id AS "examId", max(x.at) AS at FROM (
      SELECT g.enrollment_id, g.exam_id, g.saved_at AS at FROM entered_grades g
      WHERE g.exam_id = ANY(${exams}) AND g.enrollment_id = ANY(${enrollments})
      UNION ALL
      -- The first row only writes down the result that was there already. A later one counts when it has another result
      SELECT d.enrollment_id, d.exam_id, d.decided_at FROM (
        SELECT d.*, lag(d.id) OVER w AS earlier, lag(ROW(d.points, d.total, d.attempt_id)) OVER w AS before
        FROM exam_result_decisions d
        WHERE d.kind = 'USED' AND d.exam_id = ANY(${exams}) AND d.enrollment_id = ANY(${enrollments})
        WINDOW w AS (PARTITION BY d.enrollment_id, d.exam_id ORDER BY d.number)
      ) d
      WHERE d.earlier IS NOT NULL AND ROW(d.points, d.total, d.attempt_id) IS DISTINCT FROM d.before
      UNION ALL
      -- A new attempt counts from the end of its makeup exam. When admin withdraws it after that, the old one is back
      SELECT n.id, m.exam_id, GREATEST(m.ends_at, m.withdrawn_at) FROM enrollments n
      JOIN exam_makeups m ON m.student_id = n.student_id JOIN exam_attempts a ON a.makeup_id = m.id
      WHERE n.id = ANY(${enrollments}) AND m.exam_id = ANY(${exams}) AND (m.withdrawn_at IS NULL OR m.withdrawn_at >= m.ends_at)
    ) x GROUP BY x.enrollment_id, x.exam_id`
  return new Map(rows.map((row) => [gradeKey(row.examId, row.enrollmentId), row.at]))
}

/**
 * 5.4 for a grade that came with a transfer: the latest change, correction or release of the same exam in the old
 * enrollments. The keys have the new exam and the new enrollment
 */
export async function changesOfMovedGrades(
  tx: Tx, exams: ReadyExam[], facts: EnrollmentFact[], now: Date
): Promise<Map<string, Date>> {
  const sources: { key: string; examId: string; enrollmentId: string }[] = []
  for (const exam of exams) {
    for (const fact of facts.filter((f) => f.offering.id === exam.offeringId)) {
      for (let old = fact.transferredFrom; old; old = old.transferredFrom) {
        const same = old.offering.exams.find((x) => x.type === exam.type)
        if (same) sources.push({ key: gradeKey(exam.id, fact.id), examId: same.id, enrollmentId: old.id })
      }
    }
  }
  const last = new Map<string, Date>()
  if (sources.length === 0) return last

  const examIds = [...new Set(sources.map((source) => source.examId))]
  const changes = await lastGradeChanges(tx, examIds, sources.map((source) => source.enrollmentId))
  const releases = await examReleases(tx, examIds, now)
  const corrections = await tx.exam.findMany({ where: { id: { in: examIds } }, select: { id: true, correctedAt: true } })
  const correctedAt = new Map(corrections.map((exam) => [exam.id, exam.correctedAt]))
  for (const { key, examId, enrollmentId } of sources) {
    const release = releases.get(examId)
    const moments = [
      changes.get(gradeKey(examId, enrollmentId)), correctedAt.get(examId), release?.released ? release.at : null,
    ]
    for (const at of moments) if (at && at <= now && at > (last.get(key) ?? 0)) last.set(key, at)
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
  return new Map(rows.map((row) => [row.id, row.versions]))
}

/** `correct`: the place of the correct option, from 0 */
export type Answer = { text: string; options: string[]; correct: number }

/** 4.2: the questions that were not removed, in the order of the exam */
export function findAnswers(tx: Tx, examId: string, now: Date): Promise<Answer[]> {
  return tx.$queryRaw<Answer[]>`
    SELECT v.text, v.options, array_position(v.option_keys, k.correct_key) - 1 AS correct
    FROM exam_questions q JOIN exams e ON e.id = q.exam_id
    JOIN question_versions v ON v.question_id = q.question_id AND v.number = q.version
    JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version
    WHERE e.id = ${examId}::uuid AND q.state = 'IN' AND ${OFFICIAL} AND ${isReleased(now)}
    ORDER BY q.position, q.id`
}

export type ReadyChoices = { classes: ReadyClass[]; subjects: { id: string; name: string }[] }

/** 1.4: only what has a ready exam, so the lists also say nothing about other exams (1.7) */
export async function readyChoices(tx: Tx, now: Date): Promise<ReadyChoices> {
  const offerings = Prisma.sql`SELECT e.offering_id FROM exams e WHERE ${OFFICIAL} AND ${isReleased(now)}`
  return {
    classes: await tx.$queryRaw<ReadyClass[]>`
      SELECT ${CLASS} FROM classes c JOIN academic_years y ON y.id = c.academic_year_id
      WHERE c.id IN (SELECT x.class_id FROM (
        ${servedBy} AND cs.offering_id IN (${offerings}) UNION ${takenWith} AND n.offering_id IN (${offerings})
      ) x)
      ORDER BY y.start_date DESC, c.study_year, c.name, c.id`,
    subjects: await tx.$queryRaw<ReadyChoices['subjects']>`
      SELECT s.id, s.name FROM subjects s
      WHERE s.id IN (SELECT o.subject_id FROM offerings o WHERE o.id IN (${offerings})) ORDER BY s.name, s.id`,
  }
}

/** For the two messages of 6.5. It says whether an exam exists that is not ready, so it is only for admin */
export async function isMidtermOrFinal(tx: Tx, examId: string): Promise<boolean> {
  return (await tx.exam.count({ where: { id: examId, type: { in: ['MIDTERM', 'FINAL'] } } })) === 1
}
