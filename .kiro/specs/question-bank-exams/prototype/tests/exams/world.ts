import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { fail, runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { toColumn } from '@/lib/academics/calendar'
import { shareExam } from '@/lib/exams/access'
import { setStarted } from '@/lib/exams/started'
import { createOfficialExams } from '@/lib/exams/operations'
import { createQuestion } from '@/lib/question-bank/operations'
import type { ContentInput } from '@/lib/question-bank/content'
import { klass, subject, user, year } from '../world'

export { user, subject, year, klass }
export { codes, confirm } from '../world'

export const T = (s: string) => new Date(`2026-${s}:00Z`) // T('11-10T09:00')
type Role = 'ADMIN' | 'TEACHER' | 'STUDENT'
/** The clock stands still, or runs from there with the real time */
export const as = (id: string, role: Role, now: Date | (() => Date)): ChangeContext =>
  ({ actor: { id, role }, ipAddress: '10.0.0.1', clock: typeof now === 'function' ? now : () => now })
export const running = (from: Date) => { const t0 = Date.now(); return () => new Date(from.getTime() + Date.now() - t0) }

/** Stands for the attempts of spec 7 */
export async function attemptsTable() {
  await db.$executeRaw`CREATE TABLE IF NOT EXISTS test_attempts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    exam_id uuid NOT NULL REFERENCES exams, student_id uuid NOT NULL REFERENCES users, makeup_id uuid, seen text)`
  setStarted((tx, examId) => tx.$queryRaw`
    SELECT student_id AS "studentId", makeup_id AS "makeupId" FROM test_attempts WHERE exam_id = ${examId}::uuid`)
}
/** The start of spec 7, only with what concerns this spec */
export const startExam = (ctx: ChangeContext, examId: string, makeupId: string | null = null) => runChange<{ seen: string }>(ctx, async (c) => {
  await shareExam(c, examId)
  const exam = await c.tx.exam.findUnique({ where: { id: examId }, include: { questions: { where: { state: 'IN' }, orderBy: { position: 'asc' } } } })
  if (!exam?.publishedAt || exam.cancelledAt || exam.startsAt! > c.now) return fail('academics.staleData')
  const seen = exam.questions.map((q) => `${q.questionId}@${q.version}`).join(' ')
  await c.tx.$executeRaw`INSERT INTO test_attempts (exam_id, student_id, makeup_id, seen) VALUES (${examId}::uuid, ${c.actorId}::uuid, ${makeupId}::uuid, ${seen})`
  return { success: true, data: { seen } }
}, null)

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
