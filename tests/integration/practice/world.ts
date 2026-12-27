import { randomUUID } from 'node:crypto'
import type { Prisma } from '@/generated/prisma/client'
import type { ChangeContext } from '@/lib/academics/change'
import { db } from '@/lib/db'
import { practiceList, practicePage, type PracticeAnswer } from '@/lib/db/queries/practice-exams'
import { practiceResult } from '@/lib/db/queries/practice-results'
import { createPractice } from '@/lib/practice/create'
import { savePractice } from '@/lib/practice/operations'
import { klass, member, saved, subject, user, year } from '../academics/world'
import { as, newQuestion, type School } from '../exams/world'

export const LIMIT = 50
export const HOUR = 3_600_000
export const NOW = new Date('2026-11-01T08:00:00Z')
export const DAY = new Date('2026-11-01T00:00:00Z')
export const after = (ms: number, from = NOW) => new Date(from.getTime() + ms)
export const student = (id: string, now = NOW): ChangeContext => as(id, 'STUDENT', now)

export const pageOf = (id: string, practice: string, now = NOW) => practicePage(db, id, practice, now)
export const resultOf = (id: string, practice: string, now = NOW) => practiceResult(db, id, practice, now)
export const listOf = (id: string, now = NOW, page = 1) => practiceList(db, id, page, now)

type Wish = { count?: number; ends?: string | null; id?: string; limit?: number }
export const make = (ctx: ChangeContext, subjectId: string, { count = 5, ends = null, id = randomUUID(), limit = LIMIT }: Wish = {}) =>
  createPractice(ctx, limit, { id, subjectId, count, ends })
/** The ID of a new practice exam */
export async function made(id: string, subjectId: string, now = NOW, wish: Wish = {}): Promise<string> {
  const data = await saved(make(student(id, now), subjectId, wish))
  if ('ask' in data) throw new Error(`not created: ${data.ask}`)
  return data.id
}
export const save = (id: string, practice: string, answers: PracticeAnswer[], submit = false, now = NOW) =>
  savePractice(student(id, now), { id: practice, answers, submit })

export const questionsOf = async (practice: string) =>
  (await db.practiceQuestion.findMany({ where: { practiceExamId: practice }, orderBy: { place: 'asc' } })).map((q) => q.questionId)

/** The right key at each place */
export async function rightAnswers(practice: string): Promise<PracticeAnswer[]> {
  const rows = await db.practiceQuestion.findMany({
    where: { practiceExamId: practice }, orderBy: { place: 'asc' }, include: { questionVersion: { include: { answerKey: true } } },
  })
  return rows.map(({ place, questionVersion }) => [place, questionVersion.answerKey!.correctKey])
}
export const wrong = (answers: PracticeAnswer[]): PracticeAnswer[] => answers.map(([place, key]) => [place, (key % 4) + 1])

/** Everything of this spec, to show that nothing was saved */
export const everythingOf = async (id: string) => ({
  exams: await db.practiceExam.findMany({ where: { studentId: id }, orderBy: { id: 'asc' } }),
  questions: await db.practiceQuestion.findMany({
    where: { practiceExam: { studentId: id } }, orderBy: [{ practiceExamId: 'asc' }, { place: 'asc' }],
  }),
  reports: await db.questionReport.findMany({ where: { studentId: id }, orderBy: { id: 'asc' } }),
})

export async function bank(s: Pick<School, 'subjectId' | 'admin'>, questions: number): Promise<string[]> {
  const ids: string[] = []
  for (let i = 0; i < questions; i++) ids.push(await newQuestion(s))
  return ids
}

let count = 0
let yearId: string | undefined
/** A student in a class of its own with several subjects, each with a bank */
export async function banks(subjects: number, questions: number) {
  yearId ??= await year(2025) // school() of the exams uses 2026
  const [admin, id] = [await user('ADMIN'), await user('STUDENT')]
  const names = Array.from({ length: subjects }, () => `تدريب ${(count += 1)}`)
  const c = await klass(yearId, 1, names.map((name) => `${name}@1`))
  const { id: membershipId } = await member(id, c, c.all, '2025-09-01')
  const ids = await Promise.all(names.map(subject))
  for (const subjectId of ids) await bank({ subjectId, admin }, questions)
  return { admin, student: id, membershipId, subjects: ids, offerings: names.map((name) => c.o[`${name}@1`]) }
}

/** Older ones, all submitted */
export const older = (studentId: string, subjectId: string, many: number, data: (i: number) => Partial<Prisma.PracticeExamCreateManyInput> = () => ({})) =>
  db.practiceExam.createMany({
    data: Array.from({ length: many }, (_, i) => ({
      id: randomUUID(), studentId, subjectId, day: DAY, dayNumber: i + 1, questionCount: 5, createdAt: NOW, submittedAt: NOW, score: 1, ...data(i),
    })),
  })

const HOST = 'site.example'
/** A request of the page to the answers route */
export function answersRequest(id: string, content: unknown, headers: Record<string, string | null> = {}): Request {
  const text = typeof content === 'string' ? content : JSON.stringify(content)
  const all = {
    host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)), ...headers,
  }
  const sent = Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null)
  return new Request(`https://${HOST}/api/practice-exams/${encodeURIComponent(id)}/answers`, { method: 'POST', headers: sent, body: text })
}
