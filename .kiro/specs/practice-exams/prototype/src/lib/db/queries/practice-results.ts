import type { Prisma } from '@/generated/prisma/client'
import { practiceState, practiceTexts, type PracticeQuestionView } from './practice-exams'
import type { OpenExamInfo } from './own-exams'

type Tx = Prisma.TransactionClient
// Reads the correct answers. Only the result page and the submission use this file

/** 4.1: one point for each question. Only for the submission, after its checks */
export async function countCorrect(tx: Tx, id: string): Promise<number> {
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM practice_questions p
    JOIN answer_keys k ON k.question_id = p.question_id AND k.number = p.version AND k.correct_key = p.option_key
    WHERE p.practice_exam_id = ${id}::uuid`
  return count
}

export type ResultQuestion = PracticeQuestionView & { correct: number; edited: boolean; reported: boolean }
export type PracticeResult =
  | { state: 'CLOSED'; exam: OpenExamInfo } | { state: 'UNFINISHED' }
  /** `questions` is null after 24 hours (4.5) */
  | { state: 'SUBMITTED'; subject: string; submittedAt: Date; correct: number; total: number; questions: ResultQuestion[] | null }

/** Null: like practiceState() */
export async function practiceResult(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticeResult | null> {
  const found = await practiceState(tx, studentId, id, now)
  if (!found) return null
  if (found.state === 'CLOSED') return found
  if (found.state !== 'SUBMITTED') return { state: 'UNFINISHED' }
  const { row, details } = found
  const head = { state: 'SUBMITTED' as const, subject: row.subject.name, submittedAt: row.submittedAt!, correct: row.correct!, total: row.questionCount }
  if (!details) return { ...head, questions: null }
  const more = await tx.$queryRaw<{ place: number; correct: number; edited: boolean; reported: boolean }[]>`
    SELECT p.place, k.correct_key AS correct, q.version <> p.version AS edited,
      EXISTS (SELECT 1 FROM question_reports r WHERE r.student_id = ${studentId}::uuid AND r.question_id = p.question_id AND r.version = p.version) AS reported
    FROM practice_questions p JOIN questions q ON q.id = p.question_id
    JOIN answer_keys k ON k.question_id = p.question_id AND k.number = p.version
    WHERE p.practice_exam_id = ${id}::uuid ORDER BY p.place`
  const texts = await practiceTexts(tx, id)
  return { ...head, questions: texts.map((t, i) => ({ ...t, ...more[i] })) }
}
