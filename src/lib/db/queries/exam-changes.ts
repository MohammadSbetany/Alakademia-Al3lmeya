import type { ExamType, Prisma } from '@/generated/prisma/client'
import { fromColumn, type Day } from '@/lib/academics/calendar'
import { shareKey, waitForKeys } from './rate-limits'

type Tx = Prisma.TransactionClient

// The reads and writes of the operations on question banks and exams. They run only inside runChange()

/** Every change of a bank or of its exams takes this lock first. False: there is no such subject */
export async function lockSubject(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`SELECT 1 FROM subjects WHERE id = ${id}::uuid FOR NO KEY UPDATE`
  return rows.length === 1
}

// PostgreSQL lets a new FOR SHARE pass a change that waits for the row. With many students at once the change would wait
// until the last one of them. So both first take a lock that has a queue.
// One queue for one exam: a request can write the ID in capital letters
const queueOf = (examId: string) => `exam:${examId.toLowerCase()}`

export async function lockExamRow(tx: Tx, id: string): Promise<void> {
  await waitForKeys(tx, [queueOf(id)])
  await tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${id}::uuid FOR NO KEY UPDATE`
}

export async function shareExamRow(tx: Tx, id: string): Promise<void> {
  await shareKey(tx, queueOf(id))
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

// ---- Settings and states ----

export const insertExam = (
  tx: Tx,
  data: {
    id: string; offeringId: string; type: ExamType; name: string; percentage: string; createdAt: Date; createdById: string | null
  }
) => tx.exam.create({ data, select: { id: true } })

export const findExam = (tx: Tx, id: string) => tx.exam.findUnique({ where: { id } })

export const findSubjectOf = async (tx: Tx, offeringId: string): Promise<string | null> =>
  (await tx.offering.findUnique({ where: { id: offeringId }, select: { subjectId: true } }))?.subjectId ?? null

/** 7.5: another exam of the offering that is not cancelled */
export async function nameIsTaken(tx: Tx, offeringId: string, name: string, ownId: string | null): Promise<boolean> {
  const same = { offeringId, name, cancelledAt: null, ...(ownId !== null && { id: { not: ownId } }) }
  return (await tx.exam.findFirst({ where: same, select: { id: true } })) !== null
}

type ExamChanges = Partial<{
  name: string | null; startsAt: Date | null; endsAt: Date | null; durationMinutes: number | null
  shuffleQuestions: boolean; shuffleOptions: boolean
  publishedAt: Date | null; cancelledAt: Date | null; releasedAt: null; correctedAt: Date
}>
export async function saveExam(tx: Tx, id: string, data: ExamChanges): Promise<void> {
  await tx.exam.update({ where: { id }, data })
}

export const countQuestions = (tx: Tx, examId: string): Promise<number> =>
  tx.examQuestion.count({ where: { examId, state: 'IN' } })

type OfExam = Pick<Awaited<ReturnType<typeof loadExam>>, 'offering'>
/** The first and last day of the semester of an exam, for W27 */
export function semesterOf({ offering: { semester, academicYear: y } }: OfExam): { start: Day; end: Day } {
  const [start, end] = semester === 'FIRST' ? [y.semester1Start, y.semester1End] : [y.semester2Start, y.semester2End]
  return { start: fromColumn(start), end: fromColumn(end) }
}

/** W32: when the next semester starts (11.4). Null: the next academic year is not in the site yet */
export async function nextSemesterStart(tx: Tx, { offering: { semester, academicYear } }: OfExam): Promise<Day | null> {
  if (semester === 'FIRST') return fromColumn(academicYear.semester2Start)
  const next = await tx.academicYear.findFirst({
    where: { startDate: { gt: academicYear.startDate } }, orderBy: { startDate: 'asc' }, select: { semester1Start: true },
  })
  return next && fromColumn(next.semester1Start)
}
