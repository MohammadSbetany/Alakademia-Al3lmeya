import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import type { ChangeContext, Outcome } from '@/lib/academics/change'
import { hebronDay, toColumn } from '@/lib/academics/calendar'
import { loadStudents } from '@/lib/academics/state'
import { loadFacts, loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { studentPage } from '@/lib/grades/student-view'
import { saveActivities } from '@/lib/grades/activities'
import { releaseGrades } from '@/lib/grades/operations'
import { isReady } from '@/lib/grades/subject'
import { klass, subject, user, year } from '../world'

export { db }
export const at = (id: string, role: 'ADMIN' | 'TEACHER' | 'STUDENT', now: Date): ChangeContext => ({ actor: { id, role }, ipAddress: '10.0.0.1', clock: () => new Date(now.getTime() + Date.now() - T0) })
const T0 = Date.now() // One clock for all, as on a server
export function ok<T>(r: Outcome<T>): T { if (!r.success) throw new Error(JSON.stringify(r)); return r.data }
export const codes = (r: Outcome<unknown>) => r.success ? 'saved' : 'warnings' in r ? r.warnings.flatMap((g) => g.warnings.map((w) => w.code)).sort().join(' ') : r.error
/** The warnings that came, after confirming them */
export async function yes<T>(run: (confirmed: string[]) => Promise<Outcome<T>>): Promise<string> {
  const first = await run([])
  if (first.success || !('warnings' in first)) return codes(first)
  ok(await run(first.warnings.map((g) => g.fingerprint)))
  return codes(first)
}
const D = toColumn
export const NOW = new Date('2027-05-20T09:00:00Z')
let n = 0
/** Year 1 with subjects in both semesters, the class of year 2 as the next one. Every exam has 2 questions with 10 points and is over */
export async function gradeSchool(students = 2, names = ['فقه@1', 'سيرة@2']) {
  const admin = await user('ADMIN'), teacher = await user('TEACHER'), tag = ++n
  const find = (y: number) => db.academicYear.findFirst({ where: { startDate: D(`${y}-09-01`) } }).then((f) => f?.id ?? year(y))
  const yearId = await find(2026), nextYear = await find(2027)
  const k = await klass(yearId, 1, names.map((x) => x.replace('@', `${tag}@`))), next = await klass(nextYear, 2, [`عقيدة${tag}@1`])
  await db.class.update({ where: { id: k.id }, data: { nextClassId: next.id } })
  const offerings = Object.values(k.o)
  const exams: Record<string, { midterm: string; final: string }> = {}
  for (const offeringId of offerings) {
    const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: offeringId } })
    await db.teacherAssignment.create({ data: { offeringId, teacherId: teacher, startedOn: D('2026-09-01'), startedById: admin } })
    const midterm = await exam(admin, offeringId, subjectId, 'MIDTERM', '40'), final = await exam(admin, offeringId, subjectId, 'FINAL', '40')
    exams[offeringId] = { midterm, final }
  }
  const list: { id: string; e: string[] }[] = []
  for (let i = 0; i < students; i++) list.push(await student(admin, k.id, offerings))
  return { admin, teacher, classId: k.id, next, offerings, exams, students: list, yearId, nextYear }
}
export type School = Awaited<ReturnType<typeof gradeSchool>>
export async function student(admin: string, classId: string, offerings: string[]) {
  const id = await user('STUDENT'), day = D('2026-09-01')
  const action = await db.studentAction.create({ data: { studentId: id, recordedById: admin, createdAt: day } })
  const m = await db.classMembership.create({ data: { studentId: id, classId, kind: 'MAIN', startedOn: day, startActionId: action.id, openedAt: day } })
  const e: string[] = []
  for (const offeringId of offerings) e.push((await db.enrollment.create({ data: { studentId: id, membershipId: m.id, offeringId, countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: day, startActionId: action.id } })).id)
  return { id, e }
}
/** Two questions with 10 points. Over on `day`, so released one day later */
export async function exam(admin: string, offeringId: string, subjectId: string, type: 'MIDTERM' | 'FINAL' | 'ADDITIONAL', percentage: string, day = '2027-05-10', name: string | null = null) {
  const id = randomUUID()
  await db.exam.create({ data: { id, offeringId, type, name, percentage, startsAt: new Date(`${day}T08:00:00Z`), endsAt: new Date(`${day}T10:00:00Z`), durationMinutes: 60, publishedAt: D('2026-09-01'), createdById: admin, createdAt: D('2026-09-01') } })
  for (const position of [1, 2]) {
    const q = randomUUID(), at = D('2026-09-01')
    await db.$transaction([
      db.question.create({ data: { id: q, subjectId, version: 1, exactKey: q, similarKey: q, searchText: q, addedById: admin, createdAt: at } }),
      db.questionVersion.create({ data: { questionId: q, number: 1, text: `س ${q}`, options: ['أ', 'ب', 'ج', 'د'], optionKeys: [1, 2, 3, 4], exactKey: q, similarKey: q, savedById: admin, createdAt: at } }),
      db.answerKey.create({ data: { questionId: q, number: 1, correctKey: 1, difficulty: 'MEDIUM' } }),
      db.examQuestion.create({ data: { examId: id, questionId: q, version: 1, position, points: '10', addedAt: at } }),
    ])
  }
  return id
}
/** `right`: how many of the two answers are right */
export async function sit(s: { id: string; e: string[] }, examId: string, right: number, enrollmentId = s.e[0], makeup: { id: string; at: Date } | null = null) {
  const x = await db.exam.findUniqueOrThrow({ where: { id: examId }, include: { questions: { orderBy: { position: 'asc' } } } })
  const startedAt = makeup?.at ?? x.startsAt!, id = randomUUID()
  await db.examAttempt.create({ data: { id, examId, studentId: s.id, makeupId: makeup?.id, enrollmentId, startedAt, endsAt: new Date(startedAt.getTime() + 3_600_000), endsSetAt: startedAt, questionOrder: [] } })
  await db.examAnswer.createMany({ data: x.questions.map((q, i) => ({ attemptId: id, questionId: q.id, examId, optionKey: i < right ? 1 : 2, page: 1, place: i + 1, savedAt: startedAt })) })
  return id
}
export const makeup = async (s: School, studentId: string, examId: string, from: Date, hours = 2) =>
  (await db.examMakeup.create({ data: { examId, studentId, startsAt: from, endsAt: new Date(from.getTime() + hours * 3_600_000), createdById: s.admin, createdAt: from } })).id
/** Both exams of an offering with full or half points, and the activities */
export async function fill(s: School, who: { id: string; e: string[] }, index: number, right: [number, number], activities: string) {
  const o = s.offerings[index]
  await sit(who, s.exams[o].midterm, right[0], who.e[index]); await sit(who, s.exams[o].final, right[1], who.e[index])
  ok(await saveActivities(at(s.teacher, 'TEACHER', NOW), { offeringId: o, percentage: '20', grades: [{ id: who.e[index], value: activities, seen: [null] }] }))
}
export const ready = async (offeringId: string, now = NOW) => {
  const rows = await db.enrollment.findMany({ where: { offeringId }, select: { id: true } })
  return (await loadFacts(db, rows.map((r) => r.id), now)).filter((e) => isReady(e)).map((e) => e.id)
}
export const release = async (s: School, offeringId: string, now = NOW, ids?: string[]) => {
  const list = ids ?? await ready(offeringId, now)
  return yes((confirmed) => releaseGrades(at(s.admin, 'ADMIN', now), { offerings: [{ offeringId, ready: list }], confirmed }))
}
export async function page(studentId: string, now = NOW) {
  const state = (await loadStudents(db, [studentId])).get(studentId)!
  return studentPage(state, await loadStudentFacts(db, [studentId], now), hebronDay(now))
}
/** The texts of the subjects, in the order of the page */
export const grades = async (studentId: string, now = NOW) => (await page(studentId, now)).years.flatMap((y) => y.semesters.flatMap((x) => x.subjects.map((r) => (r.view && r.view.state !== 'MOVED' ? `${r.view.grade ?? '-'}${r.view.passed === null ? '' : r.view.passed ? ' ناجح' : ' لم ينجح'}` : r.view?.state ?? 'none'))))
export { subject }
