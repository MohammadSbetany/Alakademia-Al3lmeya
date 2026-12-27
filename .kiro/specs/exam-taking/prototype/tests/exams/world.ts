import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { toColumn } from '@/lib/academics/calendar'
import { openAttempt, startAttempt } from '@/lib/exams/attempts'
import { createOfficialExams } from '@/lib/exams/operations'
import { createQuestion } from '@/lib/question-bank/operations'
import type { ContentInput } from '@/lib/question-bank/content'
import { klass, subject, user, year } from '../world'

export { user, subject, year, klass }
export { codes, confirm, uuid } from '../world'

export const T = (s: string) => new Date(`2026-${s}:00Z`) // T('11-10T09:00')
type Role = 'ADMIN' | 'TEACHER' | 'STUDENT'
/** The clock stands still, or runs from there with the real time */
export const as = (id: string, role: Role, now: Date | (() => Date)): ChangeContext =>
  ({ actor: { id, role }, ipAddress: '10.0.0.1', clock: typeof now === 'function' ? now : () => now })
export const running = (from: Date) => { const t0 = Date.now(); return () => new Date(from.getTime() + Date.now() - t0) }

/** The real start of spec 7. `seen`: the texts that the student gets */
export const startExam = async (ctx: ChangeContext, examId: string): Promise<Outcome<{ seen: string }>> => {
  const started = await startAttempt(ctx, { examId, arrivedAt: ctx.clock(), loginAt: null, intro: [] })
  if (!started.success) return started
  const open = await openAttempt(ctx, { attemptId: started.data.attemptId, arrivedAt: ctx.clock(), loginAt: null })
  if (!open.success) return open
  return { success: true, data: { seen: open.data.state === 'RUNNING' ? open.data.questions!.map((q) => q.text).join('|') : open.data.state } }
}

let n = 0
export const content = (text = `سؤال رقم ${++n}`, extra: Partial<ContentInput> = {}): ContentInput =>
  ({ text, options: [`أول ${text}`, `ثان ${text}`, `ثالث ${text}`, `رابع ${text}`], correct: 1, difficulty: 'MEDIUM', ...extra })
export async function question(ctx: ChangeContext, subjectId: string, c: ContentInput = content()): Promise<string> {
  const id = randomUUID()
  const r = await createQuestion(ctx, { id, subjectId, content: c, addAnyway: true })
  if (!r.success) throw new Error(JSON.stringify(r))
  return id
}
export function ok<T>(r: Outcome<T> | { success: false; reason: string }): T {
  if (!r.success) throw new Error(JSON.stringify(r))
  return r.data
}
export const result = (r: Outcome<unknown> | { success: false; reason: string }): string =>
  r.success ? 'saved' : 'reason' in r ? r.reason : 'warnings' in r
    ? `${r.warnings.flatMap((g) => g.warnings.map((w) => w.code)).sort().join(' ')}${r.adminOnly ? ' admin only' : ''}` : r.error

/** A class with one offering, its two official exams, an admin, a teacher and students */
export async function school(students = 2) {
  const admin = await user('ADMIN'), teacher = await user('TEACHER')
  const y = await db.academicYear.findFirst({ where: { startDate: toColumn('2026-09-01') } }).then((f) => f?.id ?? year(2026))
  const name = `مادة ${++n}`
  const k = await klass(y, 1, [`${name}@1`])
  const offeringId = k.all[0], subjectId = await subject(name)
  await db.teacherAssignment.create({ data: { offeringId, teacherId: teacher, startedOn: toColumn('2026-09-01'), startedById: admin } })
  ok(await runChange(as(admin, 'ADMIN', T('09-01T08:00')), async (c) => { await createOfficialExams(c, offeringId); return { success: true, data: null } }))
  const midterm = await db.exam.findFirstOrThrow({ where: { offeringId, type: 'MIDTERM' } })
  const ids: string[] = []
  for (let i = 0; i < students; i++) ids.push(await enroll(admin, k.id, offeringId))
  return { admin, teacher, classId: k.id, offeringId, subjectId, midterm: midterm.id, students: ids, yearId: y }
}
export async function enroll(admin: string, classId: string, offeringId: string) {
  const studentId = await user('STUDENT')
  const action = await db.studentAction.create({ data: { studentId, recordedById: admin, createdAt: T('09-01T08:00') } })
  const day = toColumn('2026-09-01')
  const m = await db.classMembership.create({ data: { studentId, classId, kind: 'MAIN', startedOn: day, startActionId: action.id, openedAt: T('09-01T08:00') } })
  await db.enrollment.create({ data: { studentId, membershipId: m.id, offeringId, countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: day, startActionId: action.id } })
  return studentId
}
export type School = Awaited<ReturnType<typeof school>>
/** Published, November 10, 09:00 to 12:00 UTC */
export async function published(s: School, questions = 3, id = s.midterm) {
  const ctx = as(s.admin, 'ADMIN', T('11-01T08:00'))
  const { addQuestions, publishExam, updateExam } = await import('@/lib/exams/operations')
  const q: string[] = []
  for (let i = 0; i < questions; i++) q.push(await question(ctx, s.subjectId))
  ok(await addQuestions(ctx, { examId: id, questionIds: q, confirmed: [] }))
  const e = await db.exam.findUniqueOrThrow({ where: { id } })
  const seen = { startsAt: null, endsAt: null, durationMinutes: null, shuffleOptions: false, shuffleQuestions: false, name: e.name }
  ok(await updateExam(ctx, { examId: id, seen, wanted: { ...seen, startsAt: T('11-10T09:00'), endsAt: T('11-10T12:00'), durationMinutes: 60 }, confirmed: [] }))
  ok(await publishExam(ctx, { examId: id }))
  return q
}
export const settings = async (id: string) => {
  const { startsAt, endsAt, durationMinutes, shuffleOptions, shuffleQuestions, name } = await db.exam.findUniqueOrThrow({ where: { id } })
  return { startsAt, endsAt, durationMinutes, shuffleOptions, shuffleQuestions, name }
}
