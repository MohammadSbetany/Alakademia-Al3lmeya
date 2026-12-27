import type { MakeupDecision, Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient
type Period = { startsAt: Date; endsAt: Date }

// Makeup exams and their requests. The student side uses this file too: it never reads a question or an answer.

/** Only students, in the order of their IDs */
export const findStudents = (tx: Tx, ids: string[]) =>
  tx.user.findMany({
    where: { id: { in: ids }, role: 'STUDENT' },
    select: { id: true, fullName: true, deactivatedAt: true },
    orderBy: { id: 'asc' },
  })

/** The students with a makeup exam of this exam that has not ended (11.5), without the makeup exam `exceptId` */
export async function withOpenMakeup(tx: Tx, examId: string, now: Date, exceptId?: string): Promise<Set<string>> {
  const rows = await tx.examMakeup.findMany({
    where: { examId, withdrawnAt: null, endsAt: { gt: now }, ...(exceptId && { id: { not: exceptId } }) },
    select: { studentId: true },
  })
  return new Set(rows.map((row) => row.studentId))
}

type NewMakeup = Period & { examId: string; studentId: string; createdById: string; createdAt: Date }
export const insertMakeup = async (tx: Tx, data: NewMakeup): Promise<string> =>
  (await tx.examMakeup.create({ data, select: { id: true } })).id

/** An exam and a student of a makeup exam never change, so they can be read before the locks */
export const findMakeup = (tx: Tx, id: string) => tx.examMakeup.findUnique({ where: { id } })

export async function saveMakeup(tx: Tx, id: string, data: Period | { withdrawnAt: Date }): Promise<void> {
  await tx.examMakeup.update({ where: { id }, data })
}

/**
 * 11.10: the request of this student, if there is one, belongs to the new makeup exam, whatever its state was:
 * waiting, rejected, or accepted with an older makeup exam. So the student always sees the newest dates (11.8).
 */
export async function acceptRequest(
  tx: Tx,
  { examId, studentId, makeupId, by, now }: { examId: string; studentId: string; makeupId: string; by: string; now: Date }
): Promise<boolean> {
  const { count } = await tx.makeupRequest.updateMany({
    where: { examId, studentId },
    data: { decision: 'ACCEPTED' satisfies MakeupDecision, note: null, decidedAt: now, decidedById: by, makeupId },
  })
  return count > 0
}
