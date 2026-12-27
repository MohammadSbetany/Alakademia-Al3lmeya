import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import type { ChangeContext, Outcome } from '@/lib/academics/change'
import { toColumn } from '@/lib/academics/calendar'
import { practiceList, practicePage } from '@/lib/db/queries/practice-exams'
import { practiceResult } from '@/lib/db/queries/practice-results'
import { createPractice, savePractice, type PracticeAnswer } from '@/lib/practice'
import { as, klass, ok, question, subject, user, year } from '../exams/world'

export const LIMIT = 50
export const NOW = new Date('2026-11-01T08:00:00Z')
export const later = (hours: number, from = NOW) => new Date(from.getTime() + hours * 3_600_000)
export const read = <X>(work: (tx: Parameters<typeof practicePage>[0]) => Promise<X>) => db.$transaction(work, { isolationLevel: 'RepeatableRead' })
export const pageOf = (s: string, id: string, now = NOW) => read((tx) => practicePage(tx, s, id, now))
export const resultOf = (s: string, id: string, now = NOW) => read((tx) => practiceResult(tx, s, id, now))
export const listOf = (s: string, now = NOW) => read((tx) => practiceList(tx, s, 1, now))
export const make = (ctx: ChangeContext, subjectId: string, count = 5, ends: string | null = null, id: string = randomUUID()) =>
  createPractice(ctx, LIMIT, { id, subjectId, count, ends })
export const made = async (s: string, subjectId: string, count = 5, now = NOW, ends: string | null = null): Promise<string> => {
  const r = ok(await make(as(s, 'STUDENT', now), subjectId, count, ends))
  if ('ask' in r) throw new Error(JSON.stringify(r))
  return r.id
}
export const save = (s: string, id: string, answers: PracticeAnswer[], submit = false, now = NOW) => savePractice(as(s, 'STUDENT', now), { id, answers, submit })
export const errorOf = (r: Outcome<unknown>) => (r.success ? 'saved' : 'error' in r ? r.error : 'warnings')
export const idsOf = async (id: string) => (await db.practiceQuestion.findMany({ where: { practiceExamId: id } })).map((q) => q.questionId)

/** One student in a class with several subjects, each with a bank */
let n = 0
export async function banks(subjects: number, questions: number) {
  const admin = await user('ADMIN'), studentId = await user('STUDENT')
  const y = await db.academicYear.findFirst({ where: { startDate: toColumn('2026-09-01') } }).then((f) => f?.id ?? year(2026))
  const names = Array.from({ length: subjects }, () => `تدريب ${++n}`)
  const k = await klass(y, 1, names.map((x) => `${x}@1`)), day = toColumn('2026-09-01')
  const action = await db.studentAction.create({ data: { studentId, recordedById: admin, createdAt: NOW } })
  const m = await db.classMembership.create({ data: { studentId, classId: k.id, kind: 'MAIN', startedOn: day, startActionId: action.id, openedAt: NOW } })
  for (const offeringId of k.all) {
    await db.enrollment.create({ data: { studentId, membershipId: m.id, offeringId, countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: day, startActionId: action.id } })
  }
  const ids = await Promise.all(names.map(subject))
  for (const id of ids) for (let i = 0; i < questions; i++) await question(as(admin, 'ADMIN', NOW), id)
  return { admin, studentId, membershipId: m.id, subjects: ids }
}
