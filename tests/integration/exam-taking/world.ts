import { randomUUID } from 'node:crypto'
import type { Difficulty, Prisma } from '@/generated/prisma/client'
import { toColumn } from '@/lib/academics/calendar'
import { fail, runChange, type Change, type ChangeContext } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { moveDeadlines } from '@/lib/db/queries/exam-attempts'
import { lockExam } from '@/lib/exams/access'
import { openAttempt, saveAnswers, startAttempt, type AttemptState, type Choice } from '@/lib/exams/attempts'
import { saved } from '../academics/world'
import { as, T, type School } from '../exams/world'

// Creates rows directly, without the operations of spec 6. Every test file has its own empty database.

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

// ---- What a student does ----

export const student = (id: string, now: Date) => as(id, 'STUDENT', now)
type Running = Extract<AttemptState, { state: 'RUNNING' }>
export function running(state: AttemptState): Running {
  if (state.state !== 'RUNNING') throw new Error(`not running: ${JSON.stringify(state)}`)
  return state
}

/** An open page of the browser: it knows its number and its tag, and counts its choices */
export async function openPage(ctx: ChangeContext, attemptId: string) {
  const { page, tag, questions, answers } = running(await saved(openAttempt(ctx, { attemptId, arrivedAt: ctx.clock() })))
  let place = 0
  const choice = (questionId: string, option: number): Choice => [questionId, option, page!, (place += 1)]
  const send = (by: ChangeContext, choices: Choice[], { submit = false, arrivedAt = by.clock(), seen = tag } = {}) =>
    saveAnswers(by, { attemptId, arrivedAt, page: page!, tag: seen, choices, submit })
  return {
    page: page!, tag, questions: questions!, answers: answers!, ids: questions!.map(({ id }) => id), choice, send,
    /** The answer to a request that must not be refused */
    save: async (...request: Parameters<typeof send>) => saved(send(...request)),
  }
}

/** Starts and opens the exam */
export async function begin(studentId: string, examId: string, now: Date) {
  const ctx = student(studentId, now)
  const { attemptId } = await saved(startAttempt(ctx, { examId, arrivedAt: now, intro: [] }))
  return { attemptId, page: await openPage(ctx, attemptId) }
}

export const answersOf = async (attemptId: string) =>
  Object.fromEntries((await db.examAnswer.findMany({ where: { attemptId } })).map((a) => [a.questionId, a.optionKey]))
export const attempt = (id: string) => db.examAttempt.findUniqueOrThrow({ where: { id } })

// ---- What admin does, with the lock of every change of an exam ----

export const changeExam = (ctx: ChangeContext, examId: string, work: (c: Change) => Promise<unknown>) =>
  saved(runChange(ctx, async (c) => {
    if (c.role !== 'ADMIN') return fail('auth.actionForbidden')
    await lockExam(c, examId)
    await work(c)
    return { success: true, data: null }
  }, null))

/** New dates or another duration */
export const newTimes = (ctx: ChangeContext, examId: string, data: Prisma.ExamUncheckedUpdateInput) =>
  changeExam(ctx, examId, async (c) => {
    await c.tx.exam.update({ where: { id: examId }, data })
    await moveDeadlines(c.tx, examId, c.now)
  })

export const admin = (s: Pick<School, 'admin'>, time: string) => as(s.admin, 'ADMIN', at(time))
export const keyOf = async (examQuestionId: string) => {
  const { questionId, version } = await db.examQuestion.findUniqueOrThrow({ where: { id: examQuestionId } })
  return db.answerKey.findUniqueOrThrow({ where: { questionId_number: { questionId, number: version } } })
}

/** Another version in the exam, with the same option keys. Without `text`, only the correct answer or the difficulty is new */
export async function correct(
  examQuestionId: string,
  now: Date,
  { text, correctKey, difficulty }: { text?: string; correctKey?: number; difficulty?: Difficulty }
): Promise<void> {
  const { questionId, version } = await db.examQuestion.findUniqueOrThrow({ where: { id: examQuestionId } })
  const old = await db.questionVersion.findUniqueOrThrow({ where: { questionId_number: { questionId, number: version } } })
  const key = await keyOf(examQuestionId)
  const number = 1 + (await db.questionVersion.count({ where: { questionId } }))
  await db.questionVersion.create({ data: { ...old, number, text: text ?? old.text } })
  await db.answerKey.create({
    data: { questionId, number, correctKey: correctKey ?? key.correctKey, difficulty: difficulty ?? key.difficulty },
  })
  await db.examQuestion.update({ where: { id: examQuestionId }, data: { version: number, ...(text && { textCorrectedAt: now }) } })
}
