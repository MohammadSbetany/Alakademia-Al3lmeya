import type { Prisma } from '@/generated/prisma/client'

/**
 * `count` random questions of the bank that are not hidden, each with the same chance (PE 1.5). Fewer when the bank
 * has fewer. Questions of exams are not left out (12.6), and nothing here says that a question is in an exam.
 */
export const pickForPractice = (
  tx: Prisma.TransactionClient,
  subjectId: string,
  count: number
): Promise<{ id: string; version: number }[]> => tx.$queryRaw`
  SELECT id, version FROM questions
  WHERE subject_id = ${subjectId}::uuid AND hidden_at IS NULL
  ORDER BY random() LIMIT ${count}`
