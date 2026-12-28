import type { Prisma } from '@/generated/prisma/client'
import type { OpenExamInfo } from './own-exams'
import { practiceState, practiceTexts, type PracticeQuestionView } from './practice-exams'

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

/** `correct`: the key of the right option. `edited`: 4.2. `reported`: by this student in practice, in this version (5.4) */
export type ResultQuestion = PracticeQuestionView & { correct: number; edited: boolean; reported: boolean }
export type PracticeResult =
  | { state: 'CLOSED'; exam: OpenExamInfo }
  | { state: 'UNFINISHED' }
  /** `questions` is null after 24 hours (4.5) */
  | { state: 'SUBMITTED'; subject: string; submittedAt: Date; score: number; total: number; questions: ResultQuestion[] | null }

/** Null: like practiceState() */
export async function practiceResult(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticeResult | null> {
  const found = await practiceState(tx, studentId, id, now)
  if (!found) return null
  if (found.state === 'CLOSED') return found
  if (found.state !== 'SUBMITTED') return { state: 'UNFINISHED' }
  const { subject, submittedAt, score, questionCount: total } = found.row
  if (!submittedAt || score === null) throw new Error('A submitted practice exam has a time and a score')
  const head = { state: 'SUBMITTED' as const, subject: subject.name, submittedAt, score, total }
  return { ...head, questions: found.details ? await resultQuestions(tx, studentId, id) : null }
}

async function resultQuestions(tx: Tx, studentId: string, id: string): Promise<ResultQuestion[]> {
  const texts = await practiceTexts(tx, id)
  const rest = await tx.$queryRaw<{ correct: number; edited: boolean; reported: boolean }[]>`
    SELECT k.correct_key AS correct, q.version <> p.version AS edited,
      EXISTS (
        SELECT 1 FROM question_reports r
        WHERE r.student_id = ${studentId}::uuid AND r.question_id = p.question_id AND r.version = p.version AND r.exam_id IS NULL
      ) AS reported
    FROM practice_questions p
    JOIN questions q ON q.id = p.question_id
    JOIN answer_keys k ON k.question_id = p.question_id AND k.number = p.version
    WHERE p.practice_exam_id = ${id}::uuid ORDER BY p.place`
  return texts.map((question, i) => ({ ...question, ...rest[i] }))
}
