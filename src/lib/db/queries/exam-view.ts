import type { Prisma } from '@/generated/prisma/client'

// What a student may see of the questions of an exam. The preview (9.10) and the exam screen of spec 7 use it.
// It never reads the correct answers: tests/unit/answer-secrecy.test.ts checks this

/** `key` belongs to the option, and says nothing about its place in the bank or whether it is right */
export type StudentOption = { key: number; text: string }
/** `id` is the question in this exam, never the ID in the bank */
export type StudentQuestion = { id: string; text: string; points: string; options: StudentOption[] }

/** The caller checks that this person may see them now: admin, a teacher of the offering, or a student who started */
export async function studentQuestions(tx: Prisma.TransactionClient, examId: string): Promise<StudentQuestion[]> {
  const rows = await tx.examQuestion.findMany({
    where: { examId, state: 'IN' },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, points: true, questionVersion: { select: { text: true, options: true, optionKeys: true } } },
  })
  return rows.map(({ id, points, questionVersion: { text, options, optionKeys } }) => ({
    id,
    text,
    points: points.toString(),
    options: options.map((option, i) => ({ key: optionKeys[i], text: option })),
  }))
}
