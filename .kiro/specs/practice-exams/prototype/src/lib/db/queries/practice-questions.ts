import { Prisma } from '@/generated/prisma/client'
import type { Day } from '@/lib/academics/calendar'
import { isReleased } from './exam-release'

type Tx = Prisma.TransactionClient

/**
 * 12.6: the questions of a subject that this student may practice now, with `q` as the row of the question.
 * `secret`: every question of an exam that is not over, in the bank version and in the version of the exam
 */
const allowed = (subjectId: string, studentId: string, now: Date, today: Day) => Prisma.sql`
  WITH secret AS MATERIALIZED (
    SELECT DISTINCT eq.question_id, v.similar_key, sq.similar_key AS bank_key
    FROM exams e
    JOIN offerings o ON o.id = e.offering_id AND o.subject_id = ${subjectId}::uuid
    JOIN academic_years y ON y.id = o.academic_year_id
    JOIN exam_questions eq ON eq.exam_id = e.id AND eq.state <> 'DROPPED'
    JOIN question_versions v ON v.question_id = eq.question_id AND v.number = eq.version
    JOIN questions sq ON sq.id = eq.question_id
    WHERE e.cancelled_at IS NULL AND (
      CASE WHEN e.published_at IS NULL
        THEN ${today}::date <= CASE o.semester WHEN 'FIRST' THEN y.semester1_end ELSE y.semester2_end END
          OR e.ends_at > ${now}::timestamptz
        ELSE NOT ${isReleased(now)} END
      OR EXISTS (SELECT 1 FROM exam_makeups m WHERE m.exam_id = e.id AND m.student_id = ${studentId}::uuid
        AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz))
  ), allowed AS (
    SELECT q.id, q.version FROM questions q
    WHERE q.subject_id = ${subjectId}::uuid AND q.hidden_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM secret s WHERE s.question_id = q.id)
      AND NOT EXISTS (SELECT 1 FROM secret s WHERE s.similar_key = q.similar_key)
      AND NOT EXISTS (SELECT 1 FROM secret s WHERE s.bank_key = q.similar_key)
  )`

/** `count` random questions, each with the same chance (practice-exams 1.5) */
export const pickForPractice = (tx: Tx, subjectId: string, studentId: string, count: number, now: Date, today: Day) =>
  tx.$queryRaw<{ id: string; version: number }[]>`${allowed(subjectId, studentId, now, today)}
    SELECT id, version FROM allowed ORDER BY random() LIMIT ${count}`

export type Shown = { questionId: string; version: number }
/**
 * May this student still see all of these questions (practice-exams 3.7, 4.4, 7.7)? Only yes or no, so no caller can say which one is missing.
 * It also compares the version that the student saw: after an edit in the bank, only that old text can be the same as a new exam question.
 */
export async function allAllowed(tx: Tx, subjectId: string, studentId: string, shown: Shown[], now: Date, today: Day): Promise<boolean> {
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`${allowed(subjectId, studentId, now, today)}
    SELECT count(*)::int AS count FROM unnest(${shown.map((q) => q.questionId)}::uuid[], ${shown.map((q) => q.version)}::int[]) n (id, version)
    JOIN allowed a ON a.id = n.id JOIN question_versions v ON v.question_id = n.id AND v.number = n.version
    WHERE NOT EXISTS (SELECT 1 FROM secret s WHERE s.similar_key = v.similar_key)
      AND NOT EXISTS (SELECT 1 FROM secret s WHERE s.bank_key = v.similar_key)`
  return count === shown.length
}

/** For practice-exams 7.8: many practice exams at once, but not during a change of the bank or of an exam of this subject */
export async function shareBank(tx: Tx, subjectId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM subjects WHERE id = ${subjectId}::uuid FOR SHARE`
}
