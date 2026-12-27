import type { Prisma } from '@/generated/prisma/client'
import type { IntroContent } from '@/lib/exams/intro-rules'

type Tx = Prisma.TransactionClient

// Questions before the exam (Requirement 16). Everybody who may see the exam may see them

/** The ones in use, in their order */
export const introQuestions = (tx: Tx, examId: string) =>
  tx.examIntroQuestion.findMany({
    where: { examId, retiredAt: null },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, seriesId: true, position: true, type: true, text: true, boxes: true, required: true },
  })

/** 18.1, for the page of the student: only what it shows */
export const introForStudent = (tx: Tx, examId: string) =>
  tx.examIntroQuestion.findMany({
    where: { examId, retiredAt: null },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, type: true, text: true, boxes: true, required: true },
  })

/** 16.7: an answered one stays for its answers, the others go */
export async function removeIntro(tx: Tx, ids: string[], answered: Set<string>, now: Date): Promise<void> {
  await tx.examIntroQuestion.updateMany({ where: { id: { in: ids.filter((id) => answered.has(id)) } }, data: { retiredAt: now } })
  await tx.examIntroQuestion.deleteMany({ where: { id: { in: ids.filter((id) => !answered.has(id)) } } })
}

export async function moveIntro(tx: Tx, id: string, position: number): Promise<void> {
  await tx.examIntroQuestion.update({ where: { id }, data: { position } })
}

type NewIntro = IntroContent & { examId: string; seriesId: string; position: number; createdAt: Date }
export const insertIntro = async (tx: Tx, data: NewIntro): Promise<string> =>
  (await tx.examIntroQuestion.create({ data, select: { id: true } })).id
