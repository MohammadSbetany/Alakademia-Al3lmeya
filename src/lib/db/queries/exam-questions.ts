import type { ExamQuestionState, Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// The questions of an exam as rows: which ones, in which version, order and with how many points. No texts, no answers.
// For the operations: they run only inside runChange(), with the exam locked

export type ExamRow = {
  id: string; questionId: string; version: number; position: number; points: Prisma.Decimal; state: ExamQuestionState
}

/** All rows in their order, also those that were taken out */
export const examRows = (tx: Tx, examId: string): Promise<ExamRow[]> =>
  tx.examQuestion.findMany({
    where: { examId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, questionId: true, version: true, position: true, points: true, state: true },
  })

/** 8.6: what another exam gives: its questions with their points, without the hidden ones */
export async function rowsToCopy(tx: Tx, examId: string): Promise<{ questionId: string; points: string }[]> {
  const rows = await tx.examQuestion.findMany({
    where: { examId, state: 'IN', questionVersion: { question: { hiddenAt: null } } },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { questionId: true, points: true },
  })
  return rows.map(({ questionId, points }) => ({ questionId, points: points.toString() }))
}

/** The version that the bank has now. Without an entry: hidden, of another subject, or no question */
export async function bankVersions(tx: Tx, subjectId: string, ids: string[]): Promise<Map<string, number>> {
  const where = { id: { in: ids }, subjectId, hiddenAt: null }
  const rows = await tx.question.findMany({ where, select: { id: true, version: true } })
  return new Map(rows.map(({ id, version }) => [id, version]))
}

/** `dropped`: its row from before the first start is used again, because a question is in an exam only once */
export type NewRow = Pick<ExamRow, 'questionId' | 'version' | 'position'> & { points: string; dropped: boolean }
export async function insertRows(tx: Tx, examId: string, rows: NewRow[], now: Date): Promise<void> {
  const fresh: Prisma.ExamQuestionCreateManyInput[] = []
  for (const { dropped, ...row } of rows) {
    const data = { ...row, state: 'IN', addedAt: now } as const
    if (!dropped) fresh.push({ ...data, examId })
    else {
      const where = { examId_questionId: { examId, questionId: row.questionId } }
      await tx.examQuestion.update({ where, data: { ...data, textCorrectedAt: null } })
    }
  }
  await tx.examQuestion.createMany({ data: fresh })
}

type RowChanges = Partial<{ state: ExamQuestionState; position: number; version: number; textCorrectedAt: Date }>
export async function saveRow(tx: Tx, id: string, data: RowChanges): Promise<void> {
  await tx.examQuestion.update({ where: { id }, data })
}

export async function savePoints(tx: Tx, ids: string[], points: string): Promise<void> {
  await tx.examQuestion.updateMany({ where: { id: { in: ids } }, data: { points } })
}

/** 10.4: the questions of this exam whose bank has another version than the exam. For the page of admin */
export async function otherVersionInBank(tx: Prisma.TransactionClient, examId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT i.id FROM exam_questions i JOIN questions q ON q.id = i.question_id
    WHERE i.exam_id = ${examId}::uuid AND q.version <> i.version`
  return rows.map(({ id }) => id)
}
