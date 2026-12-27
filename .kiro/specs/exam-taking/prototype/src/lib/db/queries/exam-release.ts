import { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// The one definition of "released" (12.1, 12.2). `e` is always the row of the exam.

/** How long an official exam waits for makeup requests after its end. A demo exam does not wait */
const requestTime = Prisma.sql`CASE e.type WHEN 'DEMO' THEN interval '0' ELSE interval '24 hours' END`

/** Everything that 12.1 asks for is true at `now` */
const conditions = (now: Date) => Prisma.sql`(
  e.published_at IS NOT NULL AND e.cancelled_at IS NULL AND e.ends_at + ${requestTime} <= ${now}::timestamptz
  AND NOT EXISTS (SELECT 1 FROM exam_makeups m WHERE m.exam_id = e.id AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz)
  AND NOT EXISTS (SELECT 1 FROM makeup_requests r WHERE r.exam_id = e.id AND r.decision IS NULL))`

/** The latest moment that 12.1 waits for, as far as the exam and its makeup exams say now. It can be in the future */
const moment = Prisma.sql`GREATEST(e.published_at, e.ends_at + ${requestTime},
  (SELECT max(m.ends_at) FROM exam_makeups m WHERE m.exam_id = e.id AND m.withdrawn_at IS NULL),
  (SELECT max(LEAST(m.ends_at, m.withdrawn_at)) FROM exam_makeups m WHERE m.exam_id = e.id AND m.withdrawn_at IS NOT NULL),
  (SELECT max(r.decided_at) FROM makeup_requests r WHERE r.exam_id = e.id))`

/** 12.1: once released, an exam stays released, except while it is cancelled or a draft */
export const isReleased = (now: Date) => Prisma.sql`(
  e.published_at IS NOT NULL AND e.cancelled_at IS NULL AND (e.released_at IS NOT NULL OR ${conditions(now)}))`

/** 12.3: this student also has no own makeup exam that has not ended. For every student it is the same rule, whenever the makeup was given */
export const isVisibleTo = (student: string | Prisma.Sql, now: Date) => Prisma.sql`(${isReleased(now)}
  AND NOT EXISTS (SELECT 1 FROM exam_makeups m WHERE m.exam_id = e.id AND m.student_id = ${student}::uuid
    AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz))`

/**
 * Must run before every change of an exam, its dates, makeup exams or requests, with the row locked.
 * If the exam is released at this moment, it writes this down, and no later change can take it back.
 */
export async function writeDownRelease(tx: Tx, examId: string, now: Date): Promise<void> {
  await tx.$executeRaw`UPDATE exams e SET released_at = ${moment}
    WHERE e.id = ${examId}::uuid AND e.released_at IS NULL AND ${conditions(now)}`
}

/** 9.9 in SQL, for the filters of the lists. examState() in lib/exams/rules.ts gives the same answer for one exam */
export const stateOf = (now: Date) => Prisma.sql`(CASE
  WHEN e.cancelled_at IS NOT NULL THEN 'CANCELLED' WHEN e.published_at IS NULL THEN 'DRAFT' WHEN ${isReleased(now)} THEN 'RELEASED'
  WHEN e.starts_at > ${now}::timestamptz THEN 'PUBLISHED' WHEN e.ends_at > ${now}::timestamptz THEN 'RUNNING' ELSE 'ENDED' END)`

export type Release = {
  examId: string; released: boolean
  /** When it was released, or, if nothing changes, when it will be. Null: a draft */
  at: Date | null
  /** Requests without a decision. While there are some, `at` can become later (12.4) */
  undecided: number
}

export async function examReleases(tx: Tx, examIds: string[], now: Date): Promise<Map<string, Release>> {
  const rows = await tx.$queryRaw<Release[]>`
    SELECT e.id AS "examId", ${isReleased(now)} AS released,
      CASE WHEN e.published_at IS NOT NULL THEN COALESCE(e.released_at, ${moment}) END AS at,
      (SELECT count(*)::int FROM makeup_requests r WHERE r.exam_id = e.id AND r.decision IS NULL) AS undecided
    FROM exams e WHERE e.id = ANY(${examIds}::uuid[])`
  return new Map(rows.map((r) => [r.examId, r]))
}

/** For specs 7 and 9: may this student see results and correct answers of this exam now? */
export async function resultsVisible(tx: Tx, examId: string, studentId: string, now: Date): Promise<boolean> {
  const rows = await tx.$queryRaw<{ ok: boolean }[]>`
    SELECT ${isVisibleTo(studentId, now)} AS ok FROM exams e WHERE e.id = ${examId}::uuid`
  return rows[0]?.ok ?? false
}
