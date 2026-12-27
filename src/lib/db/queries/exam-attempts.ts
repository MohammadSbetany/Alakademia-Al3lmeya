import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// The reads and writes of the operations of a student in an exam. They run only inside runChange(), and never read a
// correct answer: tests/unit/answer-secrecy.test.ts checks this

// ---- Start ----

/** A start waits for the saves of this student in this exam, so their answers count (9.3) */
export async function lockOwnAttempts(tx: Tx, examId: string, studentId: string): Promise<void> {
  await tx.$queryRaw`
    SELECT 1 FROM exam_attempts WHERE exam_id = ${examId}::uuid AND student_id = ${studentId}::uuid
    ORDER BY id FOR NO KEY UPDATE`
}

/** The questions before the exam, as they are now */
export const currentIntro = (tx: Tx, examId: string) =>
  tx.examIntroQuestion.findMany({
    where: { examId, retiredAt: null },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, type: true, boxes: true, required: true },
  })

/** The IDs of the questions in the order of the exam, and what is shuffled */
export async function findStartOrder(tx: Tx, examId: string) {
  const { questions, ...exam } = await tx.exam.findUniqueOrThrow({
    where: { id: examId },
    select: {
      shuffleQuestions: true,
      shuffleOptions: true,
      questions: { where: { state: 'IN' }, orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { id: true } },
    },
  })
  return { ...exam, questionIds: questions.map(({ id }) => id) }
}

/** False: the same student has just started the same exam or makeup exam (2.7) */
export async function insertAttempt(tx: Tx, attempt: Prisma.ExamAttemptCreateManyInput): Promise<boolean> {
  const { count } = await tx.examAttempt.createMany({ data: attempt, skipDuplicates: true })
  return count === 1
}

export const findAttemptIn = (tx: Tx, where: { examId: string; studentId: string; makeupId: string | null }) =>
  tx.examAttempt.findFirst({ where, select: { id: true } })

type IntroAnswerRow = { questionId: string; text: string | null; boxes: number[] }
export async function insertIntroAnswers(tx: Tx, attemptId: string, answers: IntroAnswerRow[]): Promise<void> {
  await tx.examIntroAnswer.createMany({ data: answers.map((answer) => ({ attemptId, ...answer })) })
}

/** 9.3: ends the attempt that still runs beside the new one. Its ID, or null */
export async function replaceRunning(
  tx: Tx,
  { examId, studentId, newId, now }: { examId: string; studentId: string; newId: string; now: Date }
): Promise<string | null> {
  const [ended] = await tx.examAttempt.updateManyAndReturn({
    where: { examId, studentId, id: { not: newId }, endKind: null, endsAt: { gt: now } },
    data: { endsAt: now, endsSetAt: now, endKind: 'REPLACED' },
    select: { id: true },
  })
  return ended?.id ?? null
}
