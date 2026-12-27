import { db } from '@/lib/db'
import type { ChangeContext, Outcome } from '@/lib/academics/change'
import { openAttempt, saveAnswers, startAttempt, type AttemptState, type Choice } from '@/lib/exams/attempts'
import { giveMakeups } from '@/lib/exams/makeups'
import { updateExam } from '@/lib/exams/operations'
import { as, ok, settings, T, type School } from '../exams/world'

export const student = (id: string, now: Date | (() => Date)) => as(id, 'STUDENT', now)
export const admin = (s: School, now: Date | (() => Date)) => as(s.admin, 'ADMIN', now)
/** Confirms whatever comes */
export async function yes<X>(run: (confirmed: string[]) => Promise<Outcome<X>>): Promise<X> {
  const first = await run([])
  if (first.success) return first.data
  if (!('warnings' in first)) throw new Error(JSON.stringify(first))
  return ok(await run(first.warnings.map((g) => g.fingerprint)))
}
export const start = (ctx: ChangeContext, examId: string, intro: Parameters<typeof startAttempt>[1]['intro'] = [], arrivedAt = ctx.clock()) =>
  startAttempt(ctx, { examId, arrivedAt, loginAt: null, intro })
type Running = Extract<AttemptState, { state: 'RUNNING' }>
export const running = (s: AttemptState): Running => { if (s.state !== 'RUNNING') throw new Error(JSON.stringify(s)); return s }

/** A page of the browser: knows its number and tag, and counts its choices */
export async function page(ctx: ChangeContext, attemptId: string) {
  const opened = running(ok(await openAttempt(ctx, { attemptId, arrivedAt: ctx.clock(), loginAt: null })))
  let place = 0
  const p = {
    number: opened.page!, tag: opened.tag, questions: opened.questions!, answers: opened.answers!, left: opened.left,
    choice: (questionId: string, option: number): Choice => [questionId, option, p.number, ++place],
    send: async (c: ChangeContext, choices: Choice[], submit = false, arrivedAt = c.clock()) =>
      saveAnswers(c, { attemptId, arrivedAt, page: p.number, tag: p.tag, choices, submit }),
    save: async (c: ChangeContext, choices: Choice[], submit = false, arrivedAt = c.clock()): Promise<AttemptState> => ok(await p.send(c, choices, submit, arrivedAt)),
  }
  return p
}
export async function begin(id: string, examId: string, now: Date) {
  const attemptId = ok(await start(student(id, now), examId)).attemptId
  return { attemptId, page: await page(student(id, now), attemptId) }
}
export const change = (s: School, now: Date, wanted: object, examId = s.midterm) =>
  settings(examId).then((seen) => yes((confirmed) => updateExam(admin(s, now), { examId, seen, wanted: { ...seen, ...wanted }, confirmed })))
export const makeup = (s: School, now: Date, who: string, from: string, to: string, examId = s.midterm) =>
  yes((confirmed) => giveMakeups(admin(s, now), { examId, studentIds: [who], startsAt: T(from), endsAt: T(to), confirmed }))
export const correctKey = async (examQuestionId: string) => {
  const q = await db.examQuestion.findUniqueOrThrow({ where: { id: examQuestionId } })
  return (await db.answerKey.findUniqueOrThrow({ where: { questionId_number: { questionId: q.questionId, number: q.version } } })).correctKey
}
export const answersOf = async (attemptId: string) =>
  Object.fromEntries((await db.examAnswer.findMany({ where: { attemptId } })).map((x) => [x.questionId, x.optionKey]))
export const attempt = (id: string) => db.examAttempt.findUniqueOrThrow({ where: { id } })
