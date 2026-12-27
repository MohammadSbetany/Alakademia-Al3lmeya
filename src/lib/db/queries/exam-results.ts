import { Prisma } from '@/generated/prisma/client'
import { inOrder } from '@/lib/exams/attempt-rules'
import { isVisibleTo } from './exam-release'
import { studentQuestions, type StudentQuestion } from './exam-view'
import { ownExam } from './own-exams'

// The points and correct answers of attempts. This file reads the correct answers: of the student side only the page
// /exams/[id] may import it, for studentResult(). tests/unit/answer-secrecy.test.ts checks this.

type Tx = Prisma.TransactionClient
const uuids = (list: string[]) => Prisma.sql`${list}::uuid[]`

/** 9.4: of each student in each exam the attempt that started last, without withdrawn makeup exams. `a` is the attempt */
const counting = (where: Prisma.Sql) => Prisma.sql`
  SELECT DISTINCT ON (a.exam_id, a.student_id) a.*
  FROM exam_attempts a LEFT JOIN exam_makeups w ON w.id = a.makeup_id
  WHERE w.withdrawn_at IS NULL AND ${where}
  ORDER BY a.exam_id, a.student_id, a.started_at DESC, a.makeup_id NULLS LAST`

/** 10.1 to 10.3: over the questions that are in the exam now. An attempt without a right answer has no row */
const pointsOf = (attemptIds: Prisma.Sql) => Prisma.sql`
  SELECT x.attempt_id, sum(q.points) AS points
  FROM exam_answers x
  JOIN exam_questions q ON q.id = x.exam_question_id AND q.state = 'IN'
  JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version AND k.correct_key = x.option_key
  WHERE x.attempt_id IN (${attemptIds})
  GROUP BY x.attempt_id`

/** The highest possible points of the exam `e`, the same for every student */
const TOTAL = Prisma.sql`(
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

/** 10.5: the one query for the result of a student in an exam. `pairs` has the columns exam_id and student_id */
const results = (tx: Tx, pairs: Prisma.Sql, now: Date): Promise<ExamResult[]> => tx.$queryRaw<ExamResult[]>`
  WITH pairs AS MATERIALIZED (${pairs}),
  ex AS MATERIALIZED (SELECT e.id, ${TOTAL} AS total FROM exams e WHERE e.id IN (SELECT exam_id FROM pairs)),
  counting AS MATERIALIZED (${counting(Prisma.sql`(a.exam_id, a.student_id) IN (SELECT exam_id, student_id FROM pairs)`)}),
  points AS MATERIALIZED (${pointsOf(Prisma.sql`SELECT id FROM counting`)})
  SELECT e.id AS "examId", p.student_id AS "studentId", c.id AS "attemptId",
    CASE WHEN c.id IS NULL THEN 'NO_SUBMISSION' WHEN c.ends_at > ${now}::timestamptz THEN 'RUNNING' ELSE 'RESULT' END AS kind,
    CASE WHEN c.ends_at <= ${now}::timestamptz THEN trim_scale(COALESCE(r.points, 0))::text END AS points,
    ex.total, ${isVisibleTo(Prisma.sql`p.student_id`, now)} AS visible
  FROM pairs p JOIN exams e ON e.id = p.exam_id JOIN ex ON ex.id = e.id
  LEFT JOIN counting c ON c.exam_id = p.exam_id AND c.student_id = p.student_id
  LEFT JOIN points r ON r.attempt_id = c.id
  ORDER BY e.id, p.student_id`

/** One row for every one of these students in every one of these exams */
export const examResults = (tx: Tx, examIds: string[], studentIds: string[], now: Date): Promise<ExamResult[]> =>
  results(tx, Prisma.sql`
    SELECT DISTINCT e.exam_id, s.student_id
    FROM unnest(${uuids(examIds)}) e (exam_id) CROSS JOIN unnest(${uuids(studentIds)}) s (student_id)`, now)

/** The same for a list of pairs, for grades (spec 8): one query for many offerings with different students */
export const examResultsOf = (tx: Tx, pairs: { examId: string; studentId: string }[], now: Date): Promise<ExamResult[]> =>
  results(tx, Prisma.sql`
    SELECT DISTINCT * FROM unnest(
      ${uuids(pairs.map((pair) => pair.examId))}, ${uuids(pairs.map((pair) => pair.studentId))}
    ) p (exam_id, student_id)`, now)

export type ResultQuestion = StudentQuestion & { correctKey: number; chosenKey: number | null }
/** `points` is null without an attempt (11.3) */
export type StudentResult = { points: string | null; total: string; questions: ResultQuestion[] }

/**
 * 11.1 to 11.5, for the student of the session. Null: no own exam, or its results are not visible to this student.
 * Both checks are in here, so no page can forget them.
 */
export async function studentResult(tx: Tx, examId: string, studentId: string, now: Date): Promise<StudentResult | null> {
  if (!(await ownExam(tx, studentId, examId, now))) return null
  const [result] = await examResults(tx, [examId], [studentId], now)
  if (!result?.visible || result.kind === 'RUNNING') return null
  return { points: result.points, total: result.total, questions: await withAnswers(tx, examId, result.attemptId) }
}

/** The questions in the order of the attempt, or without an attempt in the order of the exam (11.3) */
async function withAnswers(tx: Tx, examId: string, attemptId: string | null): Promise<ResultQuestion[]> {
  const attempt = attemptId && (await tx.examAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { answers: true } }))
  const facts = await tx.$queryRaw<{ id: string; correctKey: number; addedAt: Date }[]>`
    SELECT q.id, k.correct_key AS "correctKey", q.added_at AS "addedAt"
    FROM exam_questions q JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version
    WHERE q.exam_id = ${examId}::uuid AND q.state = 'IN'`
  const byId = new Map(facts.map((fact) => [fact.id, fact]))
  const chosen = new Map(attempt ? attempt.answers.map((answer) => [answer.questionId, answer.optionKey]) : [])
  const questions = (await studentQuestions(tx, examId)).map((question) => ({
    ...question, correctKey: byId.get(question.id)!.correctKey, chosenKey: chosen.get(question.id) ?? null,
  }))
  if (!attempt) return questions
  const ordered = inOrder(attempt, questions.map((question) => ({ ...question, addedAt: byId.get(question.id)!.addedAt })))
  return ordered.map(({ added: _, ...question }) => question)
}
