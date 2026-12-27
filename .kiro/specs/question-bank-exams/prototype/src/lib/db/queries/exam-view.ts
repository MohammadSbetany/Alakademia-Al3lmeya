import type { Prisma } from '@/generated/prisma/client'

// What a student may see of the questions. The preview (9.10) and the exam screen of spec 7 both use it.
// This file must never read the table of the correct answers: tests/unit/answer-secrecy.test.ts checks this

export type StudentOption = { key: number; text: string }
export type StudentQuestion = { id: string; text: string; points: string; options: StudentOption[] }

export async function studentQuestions(tx: Prisma.TransactionClient, examId: string): Promise<StudentQuestion[]> {
  const rows = await tx.examQuestion.findMany({
    where: { examId, state: 'IN' }, orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, points: true, questionVersion: { select: { text: true, options: true, optionKeys: true } } },
  })
  return rows.map(({ id, points, questionVersion: v }) =>
    ({ id, points: points.toString(), text: v.text, options: v.options.map((text, i) => ({ key: v.optionKeys[i], text })) }))
}
