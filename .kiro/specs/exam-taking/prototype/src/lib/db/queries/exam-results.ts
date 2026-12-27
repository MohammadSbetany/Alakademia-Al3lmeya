import { Prisma } from '@/generated/prisma/client'
import { inOrder } from '@/lib/exams/attempt-rules'
import { studentQuestions, type StudentQuestion } from './exam-view'
import { isReleased, isVisibleTo } from './exam-release'

// Points, correct answers and the lists of staff. This file reads the correct answers:
// only pages of admin and teachers may import it, and studentResult() for the student after the release (§6)

type Tx = Prisma.TransactionClient
const uuids = (list: string[]) => Prisma.sql`${list}::uuid[]`

/** 9.4: started last, without withdrawn makeup exams. `a` is the attempt */
const counting = (where: Prisma.Sql) => Prisma.sql`
  SELECT DISTINCT ON (a.exam_id, a.student_id) a.* FROM exam_attempts a LEFT JOIN exam_makeups w ON w.id = a.makeup_id
  WHERE w.withdrawn_at IS NULL AND ${where} ORDER BY a.exam_id, a.student_id, a.started_at DESC, a.makeup_id NULLS LAST`

/** 10.1 to 10.3: the points of the attempt `attempt`, over the questions that are in the exam now */
const pointsOf = (attempt: Prisma.Sql) => Prisma.sql`(SELECT COALESCE(sum(q.points) FILTER (WHERE x.option_key = k.correct_key), 0)
  FROM exam_questions q JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version
  LEFT JOIN exam_answers x ON x.exam_question_id = q.id AND x.attempt_id = ${attempt}.id
  WHERE q.exam_id = ${attempt}.exam_id AND q.state = 'IN')`
const totalOf = (examId: Prisma.Sql) => Prisma.sql`(SELECT COALESCE(sum(q.points), 0) FROM exam_questions q WHERE q.exam_id = ${examId} AND q.state = 'IN')`

export type ExamResult = {
  examId: string; studentId: string
  /** RUNNING: the counting attempt has not ended, so it has no points yet */
  kind: 'RESULT' | 'NO_SUBMISSION' | 'RUNNING'
  attemptId: string | null
  /** Exact decimals as text, without zeros at the end. `points` only with RESULT */
  points: string | null; total: string
  /** May this student see it now (QE 12.3)? Specs 8 and 9 show a student nothing before */
  visible: boolean
}

/** 10.5: the one operation for the result of a student in an exam. One row for every pair */
export function examResults(tx: Tx, examIds: string[], studentIds: string[], now: Date): Promise<ExamResult[]> {
  return tx.$queryRaw<ExamResult[]>`
    WITH counting AS MATERIALIZED (${counting(Prisma.sql`a.exam_id = ANY(${uuids(examIds)}) AND a.student_id = ANY(${uuids(studentIds)})`)}),
    points AS MATERIALIZED (
      SELECT c.id, COALESCE(sum(q.points) FILTER (WHERE x.option_key = k.correct_key), 0) AS points
      FROM counting c JOIN exam_questions q ON q.exam_id = c.exam_id AND q.state = 'IN'
      JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version
      LEFT JOIN exam_answers x ON x.attempt_id = c.id AND x.exam_question_id = q.id
      GROUP BY c.id)
    SELECT e.id AS "examId", s.id AS "studentId", c.id AS "attemptId",
      CASE WHEN c.id IS NULL THEN 'NO_SUBMISSION' WHEN c.ends_at > ${now}::timestamptz THEN 'RUNNING' ELSE 'RESULT' END AS kind,
      CASE WHEN c.ends_at <= ${now}::timestamptz THEN trim_scale(COALESCE(p.points, 0))::text END AS points,
      trim_scale(t.total)::text AS total, ${isVisibleTo(Prisma.sql`s.id`, now)} AS visible
    FROM exams e CROSS JOIN unnest(${uuids(studentIds)}) s (id) CROSS JOIN LATERAL (SELECT ${totalOf(Prisma.sql`e.id`)} AS total) t
    LEFT JOIN counting c ON c.exam_id = e.id AND c.student_id = s.id LEFT JOIN points p ON p.id = c.id
    WHERE e.id = ANY(${uuids(examIds)}) ORDER BY e.id, s.id`
}

export type ResultQuestion = StudentQuestion & { correctKey: number; chosenKey: number | null }

/** 11.1 to 11.5. Null: the results are not visible to this student. The check is in here, so no page can forget it */
export async function studentResult(tx: Tx, examId: string, studentId: string, now: Date): Promise<
  { points: string | null; total: string; questions: ResultQuestion[] } | null
> {
  const [result] = await examResults(tx, [examId], [studentId], now)
  if (!result?.visible || result.kind === 'RUNNING') return null
  return { points: result.points, total: result.total, questions: await withAnswers(tx, examId, result.attemptId) }
}

/** The questions in the order of the attempt, or without an attempt in the order of the exam (11.3) */
async function withAnswers(tx: Tx, examId: string, attemptId: string | null): Promise<ResultQuestion[]> {
  const attempt = attemptId ? await tx.examAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { answers: true } }) : null
  const facts = new Map((await tx.$queryRaw<{ id: string; correctKey: number; addedAt: Date }[]>`
    SELECT q.id, k.correct_key AS "correctKey", q.added_at AS "addedAt" FROM exam_questions q JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version
    WHERE q.exam_id = ${examId}::uuid AND q.state = 'IN'`).map((r) => [r.id, r]))
  const chosen = new Map(attempt?.answers.map((x) => [x.questionId, x.optionKey]))
  const questions = await studentQuestions(tx, examId)
  const ordered = attempt ? inOrder(attempt, questions.map((q) => ({ ...q, addedAt: facts.get(q.id)!.addedAt }))).map(({ added: _, ...q }) => q) : questions
  return ordered.map((q) => ({ ...q, correctKey: facts.get(q.id)!.correctKey, chosenKey: chosen.get(q.id) ?? null }))
}

// ---------------------------------------------------------------- Lists for admin and teachers (Requirement 12)

export type AttemptListState = 'NOT_YET' | 'MISSED' | 'RUNNING' | 'SUBMITTED' | 'TIME'
export type AttemptRow = {
  studentId: string; fullName: string; classId: string; className: string; state: AttemptListState
  attemptId: string | null; makeup: boolean; startedAt: Date | null; endedAt: Date | null; answers: number; lastSavedAt: Date | null
}
/** `teacherId`: only offerings that this teacher has now, and only students whose enrollment did not end early (12.4, 14.4) */
export type AttemptFilter = { search?: string; classId?: string; state?: AttemptListState; page: number; teacherId: string | null }

const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&')

/** 12.1. The totals are over all students of the exam, the list has the filters and 20 rows */
export async function attemptList(tx: Tx, examId: string, f: AttemptFilter, now: Date): Promise<{
  rows: AttemptRow[]; found: number; totals: Record<AttemptListState, number>
}> {
  const students = Prisma.sql`
    WITH ex AS (SELECT e.* FROM exams e WHERE e.id = ${examId}::uuid AND (${f.teacherId}::uuid IS NULL OR EXISTS (
        SELECT 1 FROM teacher_assignments t WHERE t.offering_id = e.offering_id AND t.teacher_id = ${f.teacherId}::uuid AND t.ended_on IS NULL))),
    counting AS (${counting(Prisma.sql`a.exam_id = ${examId}::uuid`)}),
    people AS (
      SELECT DISTINCT ON (en.student_id) en.student_id, cm.class_id FROM ex JOIN enrollments en ON en.offering_id = ex.offering_id
      JOIN class_memberships cm ON cm.id = en.membership_id
      WHERE (${f.teacherId}::uuid IS NULL AND (cm.mistake_action_id IS NULL OR EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = ex.id AND a.student_id = en.student_id)))
        OR (cm.mistake_action_id IS NULL AND en.ended_on IS NULL AND cm.ended_on IS NULL)
      ORDER BY en.student_id, en.ended_on IS NULL DESC, en.started_on DESC, en.id),
    list AS (
      SELECT p.student_id, p.class_id, c.id AS attempt_id, c.makeup_id IS NOT NULL AS makeup, c.started_at,
        CASE WHEN c.ends_at <= ${now}::timestamptz THEN c.ends_at END AS ended_at,
        CASE WHEN c.ends_at > ${now}::timestamptz THEN 'RUNNING' WHEN c.end_kind = 'SUBMITTED' THEN 'SUBMITTED' WHEN c.id IS NOT NULL THEN 'TIME'
          WHEN COALESCE(m.ends_at, ex.ends_at) > ${now}::timestamptz OR ex.ends_at IS NULL THEN 'NOT_YET' ELSE 'MISSED' END AS state
      FROM people p CROSS JOIN ex LEFT JOIN counting c ON c.student_id = p.student_id
      LEFT JOIN LATERAL (SELECT x.ends_at FROM exam_makeups x WHERE x.exam_id = ex.id AND x.student_id = p.student_id AND x.withdrawn_at IS NULL
        ORDER BY x.created_at DESC, x.id LIMIT 1) m ON true)`
  const totals = { NOT_YET: 0, MISSED: 0, RUNNING: 0, SUBMITTED: 0, TIME: 0 }
  for (const t of await tx.$queryRaw<{ state: AttemptListState; count: number }[]>`${students} SELECT state, count(*)::int AS count FROM list GROUP BY state`) totals[t.state] = t.count
  const rows = await tx.$queryRaw<(AttemptRow & { found: number })[]>`${students}
    SELECT l.*, x.answers, x."lastSavedAt" FROM (
      SELECT l.student_id AS "studentId", u.full_name AS "fullName", l.class_id AS "classId", k.name AS "className", l.state, l.attempt_id AS "attemptId",
        l.makeup, l.started_at AS "startedAt", l.ended_at AS "endedAt", (count(*) OVER ())::int AS found
      FROM list l JOIN users u ON u.id = l.student_id JOIN classes k ON k.id = l.class_id
      WHERE u.full_name ILIKE ${`%${escapeLike(f.search ?? '')}%`} AND (${f.classId ?? null}::uuid IS NULL OR l.class_id = ${f.classId ?? null}::uuid)
        AND (${f.state ?? null}::text IS NULL OR l.state = ${f.state ?? null}::text)
      ORDER BY u.full_name, u.id LIMIT 20 OFFSET ${(f.page - 1) * 20}) l
    CROSS JOIN LATERAL (SELECT count(*)::int AS answers, max(y.saved_at) AS "lastSavedAt" FROM exam_answers y WHERE y.attempt_id = l."attemptId") x
    ORDER BY l."fullName", l."studentId"`
  return { rows: rows.map(({ found: _, ...r }) => r), found: rows[0]?.found ?? 0, totals }
}

export type StaffAttempt = {
  id: string; examId: string; studentId: string; makeup: boolean; startedAt: Date; endedAt: Date | null
  endKind: 'SUBMITTED' | 'REPLACED' | 'WITHDRAWN' | null; counts: boolean; released: boolean; answers: number; lastSavedAt: Date | null
  /** Null while it is running: then only the data of 12.2 */
  result: { points: string; total: string; questions: (ResultQuestion & { removed: boolean })[] } | null
}

/** 12.3 to 12.5. Null: no such attempt, or no right to it */
export async function staffAttempt(tx: Tx, attemptId: string, teacherId: string | null, now: Date): Promise<StaffAttempt | null> {
  const [a] = await tx.$queryRaw<(Omit<StaffAttempt, 'result'> & { points: string; total: string; questionOrder: string[]; optionSeed: string | null })[]>`
    SELECT a.id, a.exam_id AS "examId", a.student_id AS "studentId", a.makeup_id IS NOT NULL AS makeup, a.started_at AS "startedAt",
      CASE WHEN a.ends_at <= ${now}::timestamptz THEN a.ends_at END AS "endedAt", a.end_kind AS "endKind", ${isReleased(now)} AS released,
      a.id = (SELECT c.id FROM (${counting(Prisma.sql`a.exam_id = e.id AND a.student_id = a0.student_id`)}) c) AS counts,
      (SELECT count(*)::int FROM exam_answers x WHERE x.attempt_id = a.id) AS answers, (SELECT max(x.saved_at) FROM exam_answers x WHERE x.attempt_id = a.id) AS "lastSavedAt",
      trim_scale(${pointsOf(Prisma.sql`a`)})::text AS points, trim_scale(${totalOf(Prisma.sql`e.id`)})::text AS total, a.question_order AS "questionOrder", a.option_seed AS "optionSeed"
    FROM exam_attempts a JOIN exam_attempts a0 ON a0.id = a.id JOIN exams e ON e.id = a.exam_id
    WHERE a.id = ${attemptId}::uuid AND (${teacherId}::uuid IS NULL OR (
      EXISTS (SELECT 1 FROM teacher_assignments t WHERE t.offering_id = e.offering_id AND t.teacher_id = ${teacherId}::uuid AND t.ended_on IS NULL)
      AND EXISTS (SELECT 1 FROM enrollments en JOIN class_memberships cm ON cm.id = en.membership_id WHERE en.offering_id = e.offering_id
        AND en.student_id = a.student_id AND en.ended_on IS NULL AND cm.ended_on IS NULL AND cm.mistake_action_id IS NULL)))`
  if (!a || (teacherId && !a.counts)) return null
  const { points, total, questionOrder, optionSeed, ...rest } = a
  if (!a.endedAt) return { ...rest, counts: a.counts ?? false, result: null }
  const questions: (ResultQuestion & { removed: boolean })[] = (await withAnswers(tx, a.examId, a.id)).map((q) => ({ ...q, removed: false }))
  if (!teacherId) questions.push(...await removedQuestions(tx, a, { questionOrder, optionSeed }))
  return { ...rest, counts: a.counts ?? false, result: { points, total, questions } }
}

/** 12.5: the answers to questions that admin removed, after the others and without points */
async function removedQuestions(tx: Tx, a: { id: string; examId: string }, order: { questionOrder: string[]; optionSeed: string | null }) {
  const rows = await tx.examQuestion.findMany({
    where: { examId: a.examId, state: 'REMOVED', answers: { some: { attemptId: a.id } } },
    include: { answers: { where: { attemptId: a.id } }, questionVersion: { include: { answerKey: true } } },
  })
  return inOrder(order, rows.map((r) => ({
    id: r.id, addedAt: r.addedAt, text: r.questionVersion.text, points: r.points.toString(), options: r.questionVersion.options.map((text, i) => ({ key: r.questionVersion.optionKeys[i], text })),
    correctKey: r.questionVersion.answerKey!.correctKey, chosenKey: r.answers[0].optionKey, removed: true,
  }))).map(({ added: _, ...q }) => q)
}

/** 18.8: only for admin. One question, with student, class and answer */
export async function introAnswerList(tx: Tx, questionId: string, classId: string | null, page: number) {
  const where = { questionId, ...(classId && { attempt: { enrollment: { membership: { classId } } } }) }
  const rows = await tx.examIntroAnswer.findMany({
    where, skip: (page - 1) * 20, take: 20, orderBy: [{ attempt: { student: { fullName: 'asc' } } }, { attemptId: 'asc' }],
    select: { attemptId: true, text: true, boxes: true, attempt: { select: { makeupId: true, student: { select: { fullName: true } }, enrollment: { select: { membership: { select: { class: { select: { name: true } } } } } } } } },
  })
  return {
    total: await tx.examIntroAnswer.count({ where }),
    rows: rows.map((r) => ({ attemptId: r.attemptId, fullName: r.attempt.student.fullName, className: r.attempt.enrollment.membership.class.name, makeup: r.attempt.makeupId !== null, text: r.text, boxes: r.boxes })),
  }
}
