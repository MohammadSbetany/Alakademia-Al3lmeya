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
export type PracticeResult = {
  subject: string; submittedAt: Date; correct: number; total: number
  /** The questions, or why they are not shown: no longer available (4.5), or an open exam (2.5) */
  details: { questions: ResultQuestion[] } | 'GONE' | { exam: OpenExamInfo }
}
/** Null: like practiceState(). 'UNFINISHED': not submitted, so there is no result. Also in one REPEATABLE READ transaction */
export async function practiceResult(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticeResult | 'UNFINISHED' | null> {
  const found = await practiceState(tx, studentId, id, now)
  if (!found) return null
  if (found.state !== 'SUBMITTED') return 'UNFINISHED'
  const { row, details } = found
  const head = { subject: row.subject.name, submittedAt: row.submittedAt!, correct: row.correct!, total: row.questionCount }
  if (details === 'GONE') return { ...head, details }
  if (details !== 'SHOWN') return { ...head, details: { exam: details } }
  const more = await tx.$queryRaw<{ place: number; correct: number; edited: boolean; reported: boolean }[]>`
    SELECT p.place, k.correct_key AS correct, q.version <> p.version AS edited,
      EXISTS (SELECT 1 FROM question_reports r WHERE r.student_id = ${studentId}::uuid AND r.question_id = p.question_id AND r.version = p.version) AS reported
    FROM practice_questions p JOIN questions q ON q.id = p.question_id
    JOIN answer_keys k ON k.question_id = p.question_id AND k.number = p.version
    WHERE p.practice_exam_id = ${id}::uuid ORDER BY p.place`
  const texts = await practiceTexts(tx, id)
  return { ...head, details: { questions: texts.map((t, i) => ({ ...t, ...more[i] })) } }
}
