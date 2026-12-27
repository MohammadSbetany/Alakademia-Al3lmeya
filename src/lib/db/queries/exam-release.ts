import { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// The one definition of "released" (12.1). `e` is always the row of the exam.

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

/**
 * Runs before every change of an exam, its dates, makeup exams or requests, with the row locked (lockExam()).
 * If the exam is released at this moment, it writes this down, so no later change takes it back.
 */
export async function writeDownRelease(tx: Tx, examId: string, now: Date): Promise<void> {
  await tx.$executeRaw`
    UPDATE exams e SET released_at = ${moment}, updated_at = now()
    WHERE e.id = ${examId}::uuid AND e.released_at IS NULL AND ${conditions(now)}`
}
