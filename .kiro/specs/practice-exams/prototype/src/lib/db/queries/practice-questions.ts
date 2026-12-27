import type { Prisma } from '@/generated/prisma/client'

/** `count` random questions of the subject that are not hidden (question-bank-exams 12.6), each with the same chance (1.5) */
export const pickForPractice = (tx: Prisma.TransactionClient, subjectId: string, count: number) =>
  tx.$queryRaw<{ id: string; version: number }[]>`
    SELECT id, version FROM questions WHERE subject_id = ${subjectId}::uuid AND hidden_at IS NULL
    ORDER BY random() LIMIT ${count}`
