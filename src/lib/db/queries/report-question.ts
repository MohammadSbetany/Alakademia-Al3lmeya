import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// What the report of a student needs. It never reads a correct answer: the list for admin is in question-reports.ts

export const findReported = (tx: Tx, practiceExamId: string, place: number) =>
  tx.practiceQuestion.findUnique({
    where: { practiceExamId_place: { practiceExamId, place } }, select: { questionId: true, version: true },
  })

/** 5.8: a question that is in this exam now, in the version that its result shows. The caller checks that the student may see it */
export async function findReportedInExam(tx: Tx, examId: string, id: string) {
  const row = await tx.examQuestion.findFirst({
    where: { id, examId, state: 'IN' },
    select: { questionId: true, version: true, questionVersion: { select: { question: { select: { subjectId: true } } } } },
  })
  return row && { examId, questionId: row.questionId, version: row.version, subjectId: row.questionVersion.question.subjectId }
}

/**
 * 5.4: in this exam, or without `examId` in whatever practice exam. Never both together: the student would learn that the
 * question is also in the other place
 */
export const hasReported = async (
  tx: Tx, studentId: string, { questionId, version, examId = null }: { questionId: string; version: number; examId?: string | null }
): Promise<boolean> => (await tx.questionReport.count({ where: { studentId, questionId, version, examId } })) > 0

export const countReports = (tx: Tx, studentId: string, day: Date): Promise<number> =>
  tx.questionReport.count({ where: { studentId, day } })

export const insertReport = async (tx: Tx, data: Prisma.QuestionReportUncheckedCreateInput): Promise<string> =>
  (await tx.questionReport.create({ data, select: { id: true } })).id

/** 5.8: the questions of this exam that the student reported here in the version of the exam. A report from another place never shows (5.4) */
export async function reportedInExam(tx: Tx, examId: string, studentId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT q.id FROM exam_questions q
    JOIN question_reports r ON r.question_id = q.question_id AND r.version = q.version AND r.student_id = ${studentId}::uuid
      AND r.exam_id = q.exam_id
    WHERE q.exam_id = ${examId}::uuid`
  return rows.map(({ id }) => id)
}
