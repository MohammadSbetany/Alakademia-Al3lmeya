import { randomUUID } from 'node:crypto'
import type { Prisma } from '@/generated/prisma/client'
import { toColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { T, type School } from '../exams/world'

// Creates rows directly, without the operations. Every test file has its own empty database.

/** A time in UTC on November 10, the day of the exam of publish(): it runs from 09:00 to 12:00 for 60 minutes */
export const at = (time: string) => T(`11-10T${time}`)

/** An attempt that started at 09:00 and runs until 10:00 */
export async function newAttempt(
  examId: string,
  studentId: string,
  data: Partial<Prisma.ExamAttemptUncheckedCreateInput> = {}
): Promise<string> {
  const { id: enrollmentId } = await db.enrollment.findFirstOrThrow({ where: { studentId } })
  const questions = await db.examQuestion.findMany({ where: { examId, state: 'IN' }, orderBy: { position: 'asc' } })
  const startedAt = (data.startedAt as Date | undefined) ?? at('09:00')
  const { id } = await db.examAttempt.create({
    data: {
      examId, studentId, enrollmentId, startedAt, endsAt: at('10:00'), endsSetAt: startedAt,
      questionOrder: questions.map((q) => q.id), ...data,
    },
  })
  return id
}

export const submitted = (id: string, now: Date) =>
  db.examAttempt.update({ where: { id }, data: { endsAt: now, endsSetAt: now, endKind: 'SUBMITTED' } })

/** The enrollment ends early on this day */
export async function leaves(studentId: string, day: string): Promise<void> {
  const { id, startActionId } = await db.enrollment.findFirstOrThrow({ where: { studentId } })
  await db.enrollment.update({ where: { id }, data: { endedOn: toColumn(day), endKind: 'LEFT', endActionId: startActionId } })
}

/** The membership is marked "added by mistake" */
export async function addedByMistake(studentId: string, wrong = true): Promise<void> {
  const { id, startActionId } = await db.classMembership.findFirstOrThrow({ where: { studentId } })
  await db.classMembership.update({ where: { id }, data: { mistakeActionId: wrong ? startActionId : null } })
}

export const enrollmentOf = async ({ offeringId }: School, studentId: string) =>
  db.enrollment.findFirstOrThrow({ where: { offeringId, studentId } })

/** A question before the exam. Without `data`, an open one that needs an answer */
export async function newIntro(
  examId: string,
  position: number,
  data: Partial<Prisma.ExamIntroQuestionUncheckedCreateInput> = {}
): Promise<string> {
  const row = { type: 'OPEN' as const, text: `سؤال ${position}`, boxes: [], required: true, createdAt: at('07:00') }
  return (await db.examIntroQuestion.create({ data: { ...row, seriesId: randomUUID(), examId, position, ...data } })).id
}
