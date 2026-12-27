import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// The reads and writes of the operations on question banks and exams. They run only inside runChange()

/** Every change of a bank or of its exams takes this lock first. False: there is no such subject */
export async function lockSubject(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`SELECT 1 FROM subjects WHERE id = ${id}::uuid FOR NO KEY UPDATE`
  return rows.length === 1
}

export async function lockExamRow(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${id}::uuid FOR NO KEY UPDATE`
}

export async function shareExamRow(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${id}::uuid FOR SHARE`
}

/** Where an exam belongs. An exam never moves to another offering */
export async function findExamPlace(tx: Tx, id: string): Promise<{ offeringId: string; subjectId: string } | null> {
  const row = await tx.exam.findUnique({
    where: { id },
    select: { offeringId: true, offering: { select: { subjectId: true } } },
  })
  return row && { offeringId: row.offeringId, subjectId: row.offering.subjectId }
}

export const loadExam = (tx: Tx, id: string) =>
  tx.exam.findUniqueOrThrow({ where: { id }, include: { offering: { include: { academicYear: true } } } })

/** `createdById` stays empty: they came with the offering. The audit entry has the person */
export const insertOfficialExams = (tx: Tx, offeringId: string, createdAt: Date) =>
  tx.exam.createManyAndReturn({
    data: (['MIDTERM', 'FINAL'] as const).map((type) => ({ offeringId, type, percentage: 40, createdAt })),
    select: { id: true, type: true, percentage: true },
  })
