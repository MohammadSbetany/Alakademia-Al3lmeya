import { Prisma } from '@/generated/prisma/client'
import { isVisibleTo } from './exam-release'

// The points of attempts. This file reads the correct answers, but it returns only points, the total and `visible`, never
// an answer. So of the student side the two pages of the grades may reach it (tests/unit/answer-secrecy.test.ts).
// They must show nothing of a row that is not `visible`: lib/grades/student-view.ts does that

type Tx = Prisma.TransactionClient
const uuids = (list: string[]) => Prisma.sql`${list}::uuid[]`

/** 9.4: of each student in each exam the attempt that started last, without withdrawn makeup exams. `a` is the attempt */
export const countingAttempts = (where: Prisma.Sql, columns = Prisma.sql`a.*`) => Prisma.sql`
  SELECT DISTINCT ON (a.exam_id, a.student_id) ${columns}
  FROM exam_attempts a LEFT JOIN exam_makeups w ON w.id = a.makeup_id
  WHERE w.withdrawn_at IS NULL AND ${where}
  ORDER BY a.exam_id, a.student_id, a.started_at DESC, a.makeup_id NULLS LAST`

/** 10.1 to 10.3: over the questions that are in the exam now. An attempt without a right answer has no row */
export const pointsOf = (attemptIds: Prisma.Sql) => Prisma.sql`
  SELECT x.attempt_id, sum(q.points) AS points
  FROM exam_answers x
  JOIN exam_questions q ON q.id = x.exam_question_id AND q.state = 'IN'
  JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version AND k.correct_key = x.option_key
  WHERE x.attempt_id IN (${attemptIds})
  GROUP BY x.attempt_id`

/** The highest possible points of the exam `e`, the same for every student */
export const TOTAL = Prisma.sql`(
  SELECT trim_scale(COALESCE(sum(q.points), 0))::text FROM exam_questions q WHERE q.exam_id = e.id AND q.state = 'IN'
)`

export type ExamResult = {
  examId: string
  studentId: string
  /** RUNNING: the counting attempt has not ended, so it has no points yet */
  kind: 'RESULT' | 'NO_SUBMISSION' | 'RUNNING'
  attemptId: string | null
  /** Exact decimals as text, without zeros at the end. Only with RESULT */
  points: string | null
  total: string
  /** May this student see it now (QE 12.3)? Specs 8 and 9 show a student nothing before */
  visible: boolean
}

/**
 * 10.5: the one query for the result of a student in an exam. One row for every pair, also without an attempt.
 * For grades (spec 8) it is a list of pairs: one query for many offerings with different students
 */
export function examResultsOf(tx: Tx, pairs: { examId: string; studentId: string }[], now: Date): Promise<ExamResult[]> {
  return tx.$queryRaw<ExamResult[]>`
    WITH pairs AS MATERIALIZED (
      SELECT DISTINCT * FROM unnest(
        ${uuids(pairs.map((pair) => pair.examId))}, ${uuids(pairs.map((pair) => pair.studentId))}
      ) p (exam_id, student_id)
    ),
    ex AS MATERIALIZED (SELECT e.id, ${TOTAL} AS total FROM exams e WHERE e.id IN (SELECT exam_id FROM pairs)),
    counting AS MATERIALIZED (${countingAttempts(Prisma.sql`(a.exam_id, a.student_id) IN (SELECT exam_id, student_id FROM pairs)`)}),
    points AS MATERIALIZED (${pointsOf(Prisma.sql`SELECT id FROM counting`)})
    SELECT e.id AS "examId", p.student_id AS "studentId", c.id AS "attemptId",
      CASE WHEN c.id IS NULL THEN 'NO_SUBMISSION' WHEN c.ends_at > ${now}::timestamptz THEN 'RUNNING' ELSE 'RESULT' END AS kind,
      CASE WHEN c.ends_at <= ${now}::timestamptz THEN trim_scale(COALESCE(r.points, 0))::text END AS points,
      ex.total, ${isVisibleTo(Prisma.sql`p.student_id`, now)} AS visible
    FROM pairs p JOIN exams e ON e.id = p.exam_id JOIN ex ON ex.id = e.id
    LEFT JOIN counting c ON c.exam_id = p.exam_id AND c.student_id = p.student_id
    LEFT JOIN points r ON r.attempt_id = c.id
    ORDER BY e.id, p.student_id`
}
