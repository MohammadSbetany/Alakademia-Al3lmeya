import { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// The one definition of "released" (12.1, 12.2). `e` is always the row of the exam.

/** How long an official exam waits for makeup requests after its end. A demo exam does not wait */
const requestTime = Prisma.sql`CASE e.type WHEN 'DEMO' THEN interval '0' ELSE interval '24 hours' END`

/** Everything that 12.1 asks for is true at `now` */
const conditions = (now: Date) => Prisma.sql`(
  e.published_at IS NOT NULL AND e.cancelled_at IS NULL AND e.ends_at + ${requestTime} <= ${now}::timestamptz
  AND NOT EXISTS (
    SELECT 1 FROM exam_makeups m
    WHERE m.exam_id = e.id AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz
  )
  AND NOT EXISTS (SELECT 1 FROM makeup_requests r WHERE r.exam_id = e.id AND r.decision IS NULL)
)`

/** The latest moment that 12.1 waits for, as far as the exam and its makeup exams say now. It can be in the future */
const moment = Prisma.sql`GREATEST(
  e.published_at,
  e.ends_at + ${requestTime},
  (SELECT max(LEAST(m.ends_at, m.withdrawn_at)) FROM exam_makeups m WHERE m.exam_id = e.id),
  (SELECT max(r.decided_at) FROM makeup_requests r WHERE r.exam_id = e.id)
)`

/** 12.1: once released, an exam stays released, except while it is cancelled or a draft */
export const isReleased = (now: Date) => Prisma.sql`(
  e.published_at IS NOT NULL AND e.cancelled_at IS NULL AND (e.released_at IS NOT NULL OR ${conditions(now)})
)`

/**
 * 12.3: a student with an own makeup exam that has not ended still waits, whenever it was given.
 * It does not check that this is an exam of the student: the caller does. `student`: an ID, or a column for a list.
 */
export const isVisibleTo = (student: string | Prisma.Sql, now: Date) => Prisma.sql`(
  ${isReleased(now)}
  AND NOT EXISTS (
    SELECT 1 FROM exam_makeups m
    WHERE m.exam_id = e.id AND m.student_id = ${student}::uuid
      AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz
  )
)`

/**
 * Runs before every change of an exam, its dates, makeup exams or requests, with the row locked (lockExam()).
 * If the exam is released at this moment, it writes this down, so no later change takes it back.
 */
export async function writeDownRelease(tx: Tx, examId: string, now: Date): Promise<void> {
  await tx.$executeRaw`
    UPDATE exams e SET released_at = ${moment}, updated_at = now()
    WHERE e.id = ${examId}::uuid AND e.released_at IS NULL AND ${conditions(now)}`
}

/**
 * When students will see the results if nothing changes, for an exam that is not released yet. Null: it is released, or
 * it is a draft, cancelled or waits for a decision, so it is not released by itself
 */
export async function nextRelease(tx: Tx, examId: string): Promise<Date | null> {
  const rows = await tx.$queryRaw<{ at: Date }[]>`
    SELECT ${moment} AS at FROM exams e
    WHERE e.id = ${examId}::uuid AND e.released_at IS NULL AND e.published_at IS NOT NULL AND e.cancelled_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM makeup_requests r WHERE r.exam_id = e.id AND r.decision IS NULL)`
  return rows[0]?.at ?? null
}

/** 9.9 in SQL, for the filters of lists. examState() in lib/exams gives the same answer for one exam */
export const stateOf = (now: Date) => Prisma.sql`(CASE
  WHEN e.cancelled_at IS NOT NULL THEN 'CANCELLED'
  WHEN e.published_at IS NULL THEN 'DRAFT'
  WHEN ${isReleased(now)} THEN 'RELEASED'
  WHEN e.starts_at > ${now}::timestamptz THEN 'PUBLISHED'
  WHEN e.ends_at > ${now}::timestamptz THEN 'RUNNING'
  ELSE 'ENDED' END)`

export type Release = {
  examId: string
  released: boolean
  /** When it was released, or will be if nothing changes. Null: a draft. While `undecided` > 0 it can become later */
  at: Date | null
  /** Requests without a decision (12.4) */
  undecided: number
}

/** An ID that does not exist is not in the result */
export async function examReleases(tx: Tx, examIds: string[], now: Date): Promise<Map<string, Release>> {
  const rows = await tx.$queryRaw<Release[]>`
    SELECT e.id AS "examId", ${isReleased(now)} AS released,
      CASE WHEN e.published_at IS NOT NULL THEN COALESCE(e.released_at, ${moment}) END AS at,
      (SELECT count(*)::int FROM makeup_requests r WHERE r.exam_id = e.id AND r.decision IS NULL) AS undecided
    FROM exams e WHERE e.id = ANY(${examIds}::uuid[])`
  return new Map(rows.map((row) => [row.examId, row]))
}

/** May this student see the results and correct answers of this own exam now? For specs 7 and 9 */
export async function resultsVisible(tx: Tx, examId: string, studentId: string, now: Date): Promise<boolean> {
  const rows = await tx.$queryRaw<{ visible: boolean }[]>`
    SELECT ${isVisibleTo(studentId, now)} AS visible FROM exams e WHERE e.id = ${examId}::uuid`
  return rows[0]?.visible ?? false
}
