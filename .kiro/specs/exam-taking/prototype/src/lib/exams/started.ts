import type { Prisma } from '@/generated/prisma/client'

export type StartedStudent = { studentId: string; makeupId: string | null }

/** 10.12 of question-bank-exams: the one check for "a student started this exam or makeup exam", one entry per attempt */
export const startedStudents = (tx: Prisma.TransactionClient, examId: string): Promise<StartedStudent[]> =>
  tx.examAttempt.findMany({ where: { examId }, select: { studentId: true, makeupId: true } })

/** 16.7 of question-bank-exams: which of these rows a student answered */
export async function answeredIntro(tx: Prisma.TransactionClient, ids: string[]): Promise<Set<string>> {
  const rows = await tx.examIntroAnswer.findMany({ where: { questionId: { in: ids } }, select: { questionId: true }, distinct: ['questionId'] })
  return new Set(rows.map((r) => r.questionId))
}
