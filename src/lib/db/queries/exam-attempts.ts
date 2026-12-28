import { Prisma, type AttemptEnd } from '@/generated/prisma/client'
import { inOffering } from './own-exams'

type Tx = Prisma.TransactionClient

// The reads and writes of the operations of a student in an exam. They run only inside runChange(), and never read a
// correct answer: tests/unit/answer-secrecy.test.ts checks this

// ---- Start ----

/** A start waits for the saves of this student in this exam, so their answers count (9.3) */
export async function lockOwnAttempts(tx: Tx, examId: string, studentId: string): Promise<void> {
  await tx.$queryRaw`
    SELECT 1 FROM exam_attempts WHERE exam_id = ${examId}::uuid AND student_id = ${studentId}::uuid
    ORDER BY id FOR NO KEY UPDATE`
}

/** The questions before the exam, as they are now */
export const currentIntro = (tx: Tx, examId: string) =>
  tx.examIntroQuestion.findMany({
    where: { examId, retiredAt: null },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, type: true, boxes: true, required: true },
  })

/** The IDs of the questions in the order of the exam, and what is shuffled */
export async function findStartOrder(tx: Tx, examId: string) {
  const { questions, ...exam } = await tx.exam.findUniqueOrThrow({
    where: { id: examId },
    select: {
      shuffleQuestions: true,
      shuffleOptions: true,
      questions: { where: { state: 'IN' }, orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { id: true } },
    },
  })
  return { ...exam, questionIds: questions.map(({ id }) => id) }
}

/** False: the same student has just started the same exam or makeup exam (2.7) */
export async function insertAttempt(tx: Tx, attempt: Prisma.ExamAttemptCreateManyInput): Promise<boolean> {
  const { count } = await tx.examAttempt.createMany({ data: attempt, skipDuplicates: true })
  return count === 1
}

export const findAttemptIn = (tx: Tx, where: { examId: string; studentId: string; makeupId: string | null }) =>
  tx.examAttempt.findFirst({ where, select: { id: true } })

type IntroAnswerRow = { questionId: string; text: string | null; boxes: number[] }
export async function insertIntroAnswers(tx: Tx, attemptId: string, answers: IntroAnswerRow[]): Promise<void> {
  await tx.examIntroAnswer.createMany({ data: answers.map((answer) => ({ attemptId, ...answer })) })
}

/**
 * When the clock of the server was set back, `now` can be before the start of an attempt. The database refuses such an end,
 * and the student could not submit
 */
const notBeforeStart = (now: Date) => Prisma.sql`GREATEST(${now}::timestamptz, started_at)`

/** 9.3: ends the attempt that still runs beside the new one. Its ID, or null */
export async function replaceRunning(
  tx: Tx,
  { examId, studentId, newId, now }: { examId: string; studentId: string; newId: string; now: Date }
): Promise<string | null> {
  const [ended] = await tx.$queryRaw<{ id: string }[]>`
    UPDATE exam_attempts SET ends_at = ${notBeforeStart(now)}, ends_set_at = ${notBeforeStart(now)}, end_kind = 'REPLACED'
    WHERE exam_id = ${examId}::uuid AND student_id = ${studentId}::uuid AND id <> ${newId}::uuid
      AND end_kind IS NULL AND ends_at > ${now}::timestamptz
    RETURNING id`
  return ended?.id ?? null
}

// ---- Page, saving and submitting ----

export const findOwnAttempt = (tx: Tx, id: string, studentId: string) =>
  tx.examAttempt.findFirst({ where: { id, studentId }, select: { examId: true } })

export type LockedAttempt = {
  id: string
  examId: string
  offeringId: string
  makeupId: string | null
  startedAt: Date
  endsAt: Date
  endKind: AttemptEnd | null
  pageNumber: number
  questionOrder: string[]
  optionSeed: string | null
  cancelled: boolean
  /** False: the student was in this offering only by mistake (8.9) */
  allowed: boolean
}

export async function lockAttempt(tx: Tx, id: string, studentId: string): Promise<LockedAttempt> {
  const [attempt] = await tx.$queryRaw<LockedAttempt[]>`
    SELECT a.id, a.exam_id AS "examId", e.offering_id AS "offeringId", a.makeup_id AS "makeupId",
      a.started_at AS "startedAt", a.ends_at AS "endsAt", a.end_kind AS "endKind", a.page_number AS "pageNumber",
      a.question_order AS "questionOrder", a.option_seed AS "optionSeed",
      e.cancelled_at IS NOT NULL AS cancelled, ${inOffering(studentId, Prisma.sql`e.offering_id`)} AS allowed
    FROM exam_attempts a JOIN exams e ON e.id = a.exam_id
    WHERE a.id = ${id}::uuid AND a.student_id = ${studentId}::uuid FOR NO KEY UPDATE OF a`
  return attempt
}

export async function setPageNumber(tx: Tx, id: string, pageNumber: number): Promise<void> {
  await tx.examAttempt.update({ where: { id }, data: { pageNumber } })
}

/** What can change in a running attempt, without the texts */
export const findContent = (tx: Tx, examId: string) =>
  tx.examQuestion.findMany({
    where: { examId, state: 'IN' },
    select: { id: true, points: true, addedAt: true, textCorrectedAt: true },
  })

/** Which of these are questions of this exam. A removed one is still known, one that never reached a student is not (5.6) */
export const findKnown = (tx: Tx, examId: string, ids: string[]) =>
  tx.examQuestion.findMany({
    where: { examId, id: { in: ids }, state: { not: 'DROPPED' } },
    select: { id: true, state: true },
  })

/** [question, option, page, place]: the page and the place in it say which of two choices is newer (6.6) */
export type Choice = [questionId: string, optionKey: number, page: number, place: number]

export async function findAnswers(tx: Tx, attemptId: string, questionIds?: string[]): Promise<Choice[]> {
  const answers = await tx.examAnswer.findMany({ where: { attemptId, questionId: { in: questionIds } } })
  return answers.map(({ questionId, optionKey, page, place }) => [questionId, optionKey, page, place])
}

const listsOf = (choices: Choice[]) => ({
  questions: choices.map(([question]) => question),
  options: choices.map(([, option]) => option),
  pages: choices.map(([, , page]) => page),
  places: choices.map(([, , , place]) => place),
})

/**
 * The newer choice wins, in whatever order the requests arrive (5.4), and the same one again changes nothing (5.5).
 * Returns how many were written.
 */
export function writeAnswers(
  tx: Tx,
  { id, examId }: { id: string; examId: string },
  choices: Choice[],
  savedAt: Date
): Promise<number> {
  const { questions, options, pages, places } = listsOf(choices)
  return tx.$executeRaw`
    INSERT INTO exam_answers (attempt_id, exam_id, exam_question_id, option_key, page, place, saved_at)
    SELECT ${id}::uuid, ${examId}::uuid, n.*, ${savedAt}::timestamptz
    FROM unnest(${questions}::uuid[], ${options}::smallint[], ${pages}::int[], ${places}::int[]) n
    ON CONFLICT (attempt_id, exam_question_id) DO UPDATE
    SET option_key = EXCLUDED.option_key, page = EXCLUDED.page, place = EXCLUDED.place, saved_at = EXCLUDED.saved_at
    WHERE (exam_answers.page, exam_answers.place) < (EXCLUDED.page, EXCLUDED.place)`
}

/** For how many of these choices this one or a newer one is saved */
export async function countSaved(tx: Tx, attemptId: string, choices: Choice[]): Promise<number> {
  const { questions, pages, places } = listsOf(choices)
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count
    FROM unnest(${questions}::uuid[], ${pages}::int[], ${places}::int[]) n (question, page, place)
    JOIN exam_answers x ON x.attempt_id = ${attemptId}::uuid AND x.exam_question_id = n.question
      AND (x.page, x.place) >= (n.page, n.place)`
  return count
}

/** The end is the arrival of the submission. A save that arrived a moment later but was faster counts, so it is not after the end */
export async function submitAttempt(tx: Tx, id: string, arrivedAt: Date, now: Date): Promise<Date> {
  const [{ endsAt }] = await tx.$queryRaw<{ endsAt: Date }[]>`
    UPDATE exam_attempts a SET end_kind = 'SUBMITTED', ends_at = n.ends_at, ends_set_at = GREATEST(${now}::timestamptz, n.ends_at)
    FROM (
      SELECT GREATEST(${arrivedAt}::timestamptz, x.started_at, max(w.saved_at)) AS ends_at
      FROM exam_attempts x LEFT JOIN exam_answers w ON w.attempt_id = x.id WHERE x.id = ${id}::uuid GROUP BY x.id
    ) n WHERE a.id = ${id}::uuid RETURNING a.ends_at AS "endsAt"`
  return endsAt
}

// ---- Changes of admin, with the exam locked by lockExam() ----

/** One entry for each attempt. `makeupId`: in this makeup exam, not in the exam itself */
export type StartedStudent = { studentId: string; makeupId: string | null }

/** 10.12 of question-bank-exams: the one check for "a student started this exam or its makeup exam" */
export const startedStudents = (tx: Tx, examId: string): Promise<StartedStudent[]> =>
  tx.examAttempt.findMany({ where: { examId }, select: { studentId: true, makeupId: true } })

/** 16.7 of question-bank-exams: which of these questions before the exam a student answered */
export async function answeredIntro(tx: Tx, ids: string[]): Promise<Set<string>> {
  const rows = await tx.examIntroAnswer.findMany({
    where: { questionId: { in: ids } }, distinct: ['questionId'], select: { questionId: true },
  })
  return new Set(rows.map((row) => row.questionId))
}

/** W16 (10.7): an attempt through this membership, also through a subject that later moved to another class */
export async function hasAttempts(tx: Tx, membershipId: string): Promise<boolean> {
  const through = { OR: [{ membershipId }, { moves: { some: { fromMembershipId: membershipId } } }] }
  return (await tx.examAttempt.findFirst({ where: { enrollment: through }, select: { id: true } })) !== null
}

/**
 * 3.7: after a change of the duration, the end of the exam or a makeup exam. Only running attempts move, so an ended one
 * never opens again (3.8). A deadline that has passed becomes the moment of this change.
 */
export async function moveDeadlines(tx: Tx, examId: string, now: Date): Promise<void> {
  await tx.$executeRaw`
    UPDATE exam_attempts a SET ends_at = n.ends_at, ends_set_at = ${notBeforeStart(now)}
    FROM (
      SELECT x.id, GREATEST(
        ${now}::timestamptz, x.started_at,
        LEAST(x.started_at + e.duration_minutes * interval '1 minute', COALESCE(m.ends_at, e.ends_at))
      ) AS ends_at
      FROM exam_attempts x JOIN exams e ON e.id = x.exam_id LEFT JOIN exam_makeups m ON m.id = x.makeup_id
      WHERE x.exam_id = ${examId}::uuid AND x.end_kind IS NULL AND x.ends_at > ${now}::timestamptz
    ) n
    WHERE n.id = a.id AND n.ends_at <> a.ends_at`
}

/** 9.5: only a running attempt. An ended one keeps how it ended */
export async function endWithdrawn(tx: Tx, makeupId: string, now: Date): Promise<void> {
  await tx.$executeRaw`
    UPDATE exam_attempts SET ends_at = ${notBeforeStart(now)}, ends_set_at = ${notBeforeStart(now)}, end_kind = 'WITHDRAWN'
    WHERE makeup_id = ${makeupId}::uuid AND end_kind IS NULL AND ends_at > ${now}::timestamptz`
}
