import { Prisma, type AttemptEnd, type ExamType, type IntroType } from '@/generated/prisma/client'
import { inOrder } from '@/lib/exams/attempt-rules'
import { isReleased, isVisibleTo } from './exam-release'
import { studentQuestions, type StudentQuestion } from './exam-view'
import { ownExam } from './own-exams'
import { range, toPage, type Page } from './pages'
import { namePattern } from './users'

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

// ---- For admin and teachers (Requirement 12) ----

/**
 * Who asks: `teacherId` is the teacher of the session, or null for admin. The right of a teacher is part of every query:
 * an open assignment, only students whose enrollment did not end early, and only the attempt that counts (12.4, 14.4).
 */
type Asking = { teacherId: string | null }

const taughtBy = (teacherId: string) => Prisma.sql`EXISTS (
  SELECT 1 FROM teacher_assignments t
  WHERE t.offering_id = e.offering_id AND t.teacher_id = ${teacherId}::uuid AND t.ended_on IS NULL
)`

export type ListState = 'NOT_YET' | 'MISSED' | 'RUNNING' | 'SUBMITTED' | 'TIME'
export type AttemptRow = {
  studentId: string
  fullName: string
  classId: string
  className: string
  state: ListState
  /** The attempt that counts, with the data of 12.2 */
  attemptId: string | null
  makeup: boolean
  startedAt: Date | null
  /** Null while it is running */
  endedAt: Date | null
  answers: number
  lastSavedAt: Date | null
}
export type AttemptFilter = Asking & { search?: string; classId?: string; state?: ListState; page: number }
export type AttemptList = Page<AttemptRow> & {
  /** Over all students of the exam, without the filters */
  totals: Record<ListState, number>
}

/** The students of the exam `ex` (12.4, 12.5), each once with the class of the latest enrollment */
const people = (teacherId: string | null) => Prisma.sql`
  SELECT DISTINCT ON (en.student_id) en.student_id, cm.class_id
  FROM ex JOIN enrollments en ON en.offering_id = ex.id_of_offering
  JOIN class_memberships cm ON cm.id = en.membership_id
  WHERE ${teacherId === null
    // "Added by mistake" is no enrollment, but an attempt always stays visible
    ? Prisma.sql`cm.mistake_action_id IS NULL
        OR EXISTS (SELECT 1 FROM exam_attempts a WHERE a.exam_id = ex.id AND a.student_id = en.student_id)`
    : Prisma.sql`en.ended_on IS NULL AND cm.mistake_action_id IS NULL`}
  ORDER BY en.student_id, cm.mistake_action_id IS NULL DESC, en.ended_on DESC NULLS FIRST, en.started_on DESC, en.id`

/** 12.1. An exam that does not exist, or that this teacher does not teach, has an empty list */
export async function attemptList(tx: Tx, examId: string, filter: AttemptFilter, now: Date): Promise<AttemptList> {
  const { teacherId, search = '', classId = null, state = null, page } = filter
  const list = Prisma.sql`
    ex AS (
      SELECT e.id, e.offering_id AS id_of_offering, e.ends_at FROM exams e
      WHERE e.id = ${examId}::uuid ${teacherId === null ? Prisma.empty : Prisma.sql`AND ${taughtBy(teacherId)}`}
    ),
    people AS (${people(teacherId)}),
    counting AS (${counting(Prisma.sql`a.exam_id = ${examId}::uuid`)}),
    list AS MATERIALIZED (
      SELECT p.student_id, p.class_id, c.id AS attempt_id, c.makeup_id IS NOT NULL AS makeup, c.started_at,
        CASE WHEN c.ends_at <= ${now}::timestamptz THEN c.ends_at END AS ended_at,
        CASE
          WHEN c.ends_at > ${now}::timestamptz THEN 'RUNNING'
          WHEN c.end_kind = 'SUBMITTED' THEN 'SUBMITTED'
          WHEN c.id IS NOT NULL THEN 'TIME'
          WHEN COALESCE(m.ends_at, ex.ends_at) <= ${now}::timestamptz THEN 'MISSED'
          ELSE 'NOT_YET' END AS state
      FROM people p CROSS JOIN ex
      LEFT JOIN counting c ON c.student_id = p.student_id
      LEFT JOIN LATERAL (
        SELECT x.ends_at FROM exam_makeups x
        WHERE x.exam_id = ex.id AND x.student_id = p.student_id AND x.withdrawn_at IS NULL
        ORDER BY x.created_at DESC, x.id LIMIT 1
      ) m ON true
    )`
  const totals: AttemptList['totals'] = { NOT_YET: 0, MISSED: 0, RUNNING: 0, SUBMITTED: 0, TIME: 0 }
  const counts = await tx.$queryRaw<{ state: ListState; count: number }[]>`
    WITH ${list} SELECT state, count(*)::int AS count FROM list GROUP BY state`
  for (const row of counts) totals[row.state] = row.count

  const rows = await tx.$queryRaw<(AttemptRow & { total: number })[]>`
    WITH ${list},
    found AS (
      SELECT l.*, u.full_name, k.name AS class_name
      FROM list l JOIN users u ON u.id = l.student_id JOIN classes k ON k.id = l.class_id
      WHERE u.full_name ILIKE ${namePattern(search)}
        AND (${classId}::uuid IS NULL OR l.class_id = ${classId}::uuid) AND (${state}::text IS NULL OR l.state = ${state}::text)
    ),
    shown AS (
      SELECT *, (count(*) OVER ())::int AS total FROM found
      ORDER BY full_name, student_id ${range(page, Prisma.sql`SELECT count(*) FROM found`)}
    )
    SELECT s.student_id AS "studentId", s.full_name AS "fullName", s.class_id AS "classId", s.class_name AS "className",
      s.state, s.attempt_id AS "attemptId", s.makeup, s.started_at AS "startedAt", s.ended_at AS "endedAt",
      x.answers, x."lastSavedAt", s.total
    FROM shown s CROSS JOIN LATERAL (${savedOf(Prisma.sql`s.attempt_id`)}) x
    ORDER BY s.full_name, s.student_id`
  return { ...toPage(rows, page), totals }
}

/** The number of saved answers and the time of the last one */
const savedOf = (attemptId: Prisma.Sql) => Prisma.sql`
  SELECT count(*)::int AS answers, max(y.saved_at) AS "lastSavedAt" FROM exam_answers y WHERE y.attempt_id = ${attemptId}`

export type StaffAttempt = {
  id: string
  examId: string
  examType: ExamType
  /** Null for the midterm and the final: their name is their type */
  examName: string | null
  subject: string
  studentId: string
  makeup: boolean
  startedAt: Date
  /** Null while it is running */
  endedAt: Date | null
  /** Null: the time was over, or it is running */
  endKind: AttemptEnd | null
  /** The attempt that counts (9.4) */
  counts: boolean
  /** The results of the exam are out, for the text of 12.3 */
  released: boolean
  answers: number
  lastSavedAt: Date | null
}

/** `o` is the attempt, `e` its exam */
const staffAttempts = (tx: Tx, where: Prisma.Sql, { teacherId }: Asking, now: Date): Promise<StaffAttempt[]> => tx.$queryRaw<StaffAttempt[]>`
  SELECT o.id, o.exam_id AS "examId", e.type AS "examType", e.name AS "examName", s.name AS subject,
    o.student_id AS "studentId", o.makeup_id IS NOT NULL AS makeup, o.started_at AS "startedAt",
    CASE WHEN o.ends_at <= ${now}::timestamptz THEN o.ends_at END AS "endedAt", o.end_kind AS "endKind",
    c.counts, ${isReleased(now)} AS released, x.answers, x."lastSavedAt"
  FROM exam_attempts o JOIN exams e ON e.id = o.exam_id
  JOIN offerings f ON f.id = e.offering_id JOIN subjects s ON s.id = f.subject_id
  CROSS JOIN LATERAL (SELECT EXISTS (
    SELECT 1 FROM (${counting(Prisma.sql`a.exam_id = o.exam_id AND a.student_id = o.student_id`)}) n WHERE n.id = o.id
  ) AS counts) c
  CROSS JOIN LATERAL (${savedOf(Prisma.sql`o.id`)}) x
  WHERE ${where} ${teacherId === null ? Prisma.empty : Prisma.sql`AND c.counts AND ${taughtBy(teacherId)} AND EXISTS (
    SELECT 1 FROM enrollments en JOIN class_memberships cm ON cm.id = en.membership_id
    WHERE en.offering_id = e.offering_id AND en.student_id = o.student_id
      AND en.ended_on IS NULL AND cm.mistake_action_id IS NULL
  )`}
  ORDER BY o.started_at DESC, o.id`

/** 12.5: all attempts of one student, the newest first. Without `examId` in every exam, for the academic record (12.6) */
export const studentAttempts = (
  tx: Tx,
  { studentId, examId }: { studentId: string; examId?: string },
  asking: Asking,
  now: Date
): Promise<StaffAttempt[]> =>
  staffAttempts(tx, Prisma.sql`o.student_id = ${studentId}::uuid AND ${examId ? Prisma.sql`o.exam_id = ${examId}::uuid` : Prisma.sql`true`}`, asking, now)

export type StaffQuestion = ResultQuestion & { /** Taken out of the exam: without points, only for admin (12.5) */ removed: boolean }
export type StaffResult = { points: string; total: string; questions: StaffQuestion[] }

/** 12.3, also before the release. Null: no such attempt, or no right to it. `result` is null while it is running */
export async function staffAttempt(
  tx: Tx,
  attemptId: string,
  asking: Asking,
  now: Date
): Promise<(StaffAttempt & { result: StaffResult | null }) | null> {
  const [attempt] = await staffAttempts(tx, Prisma.sql`o.id = ${attemptId}::uuid`, asking, now)
  if (!attempt) return null
  if (!attempt.endedAt) return { ...attempt, result: null }
  const [sums] = await tx.$queryRaw<{ points: string; total: string }[]>`
    SELECT trim_scale(COALESCE((SELECT r.points FROM (${pointsOf(Prisma.sql`${attemptId}::uuid`)}) r), 0))::text AS points, ${TOTAL} AS total
    FROM exams e WHERE e.id = ${attempt.examId}::uuid`
  const questions = (await withAnswers(tx, attempt.examId, attemptId)).map((question) => ({ ...question, removed: false }))
  if (asking.teacherId === null) questions.push(...(await removedQuestions(tx, attempt)))
  return { ...attempt, result: { ...sums, questions } }
}

/** The answers to questions that admin removed */
async function removedQuestions(tx: Tx, { id: attemptId, examId }: StaffAttempt): Promise<StaffQuestion[]> {
  const attempt = await tx.examAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { questionOrder: true, optionSeed: true } })
  const rows = await tx.examQuestion.findMany({
    where: { examId, state: 'REMOVED', answers: { some: { attemptId } } },
    include: { answers: { where: { attemptId } }, questionVersion: { include: { answerKey: true } } },
  })
  const questions = rows.map(({ id, addedAt, points, answers, questionVersion: { text, options, optionKeys, answerKey } }) => ({
    id, addedAt, text, points: points.toString(),
    options: options.map((option, i) => ({ key: optionKeys[i], text: option })),
    correctKey: answerKey!.correctKey, chosenKey: answers[0].optionKey, removed: true,
  }))
  return inOrder(attempt, questions).map(({ added: _, ...question }) => question)
}

// ---- Answers before the exam. Only for admin (18.8): the caller checks the role ----

/** `boxes`: the places of the ticked boxes in `choices`, from 0 */
export type IntroAnswerShown = { text: string | null; boxes: number[] }

export type IntroAnswerRow = IntroAnswerShown & { attemptId: string; studentId: string; fullName: string; className: string; makeup: boolean }

/** 18.8: who answered this question, by name */
export async function introAnswerList(
  tx: Tx,
  questionId: string,
  { classId, page }: { classId?: string; page: number }
): Promise<Page<IntroAnswerRow>> {
  const found = Prisma.sql`
    FROM exam_intro_answers i JOIN exam_attempts a ON a.id = i.attempt_id JOIN users u ON u.id = a.student_id
    JOIN enrollments en ON en.id = a.enrollment_id JOIN class_memberships cm ON cm.id = en.membership_id
    JOIN classes k ON k.id = cm.class_id
    WHERE i.intro_question_id = ${questionId}::uuid AND (${classId ?? null}::uuid IS NULL OR k.id = ${classId ?? null}::uuid)`
  const rows = await tx.$queryRaw<(IntroAnswerRow & { total: number })[]>`
    SELECT a.id AS "attemptId", u.id AS "studentId", u.full_name AS "fullName", k.name AS "className",
      a.makeup_id IS NOT NULL AS makeup, i.text, i.boxes, (count(*) OVER ())::int AS total
    ${found} ORDER BY u.full_name, a.started_at, a.id ${range(page, Prisma.sql`SELECT count(*) ${found}`)}`
  return toPage(rows, page)
}

/** The answers of one attempt, with the questions as the student saw them */
export async function introAnswersOf(
  tx: Tx,
  attemptId: string
): Promise<(IntroAnswerShown & { questionId: string; question: string; type: IntroType; choices: string[] })[]> {
  const rows = await tx.examIntroAnswer.findMany({
    where: { attemptId },
    include: { question: true },
    orderBy: [{ question: { position: 'asc' } }, { questionId: 'asc' }],
  })
  return rows.map(({ questionId, text, boxes, question }) => ({
    questionId, text, boxes, question: question.text, type: question.type, choices: question.boxes,
  }))
}
