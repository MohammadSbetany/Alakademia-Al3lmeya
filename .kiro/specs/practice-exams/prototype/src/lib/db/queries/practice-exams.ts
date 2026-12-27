import type { Prisma } from '@/generated/prisma/client'
import { timeIsOver } from '@/lib/practice/rules'
import { openExams, type OpenExamInfo } from './own-exams'

type Tx = Prisma.TransactionClient
// This file must never read the table of the correct answers: tests/unit/answer-secrecy.test.ts checks this

export type PracticeSubject = { id: string; name: string; active: boolean }
/** 1.1, 1.2: the rule of offeringAccess() of academic-structure for whole subjects. Time in an earlier class counts too */
export async function practiceSubjects(tx: Tx, studentId: string, subjectId?: string): Promise<PracticeSubject[]> {
  return tx.$queryRaw<PracticeSubject[]>`
    SELECT s.id, s.name, bool_or(p.active) AS active FROM (
      SELECT en.offering_id, en.ended_on IS NULL AND cm.ended_on IS NULL AND cm.result IS NULL AS active
      FROM enrollments en JOIN class_memberships cm ON cm.id = en.membership_id
      WHERE en.student_id = ${studentId}::uuid AND cm.mistake_action_id IS NULL
      UNION ALL
      SELECT en.offering_id, false
      FROM enrollment_moves mv JOIN enrollments en ON en.id = mv.enrollment_id JOIN class_memberships fm ON fm.id = mv.from_membership_id
      WHERE en.student_id = ${studentId}::uuid AND fm.mistake_action_id IS NULL) p
    JOIN offerings o ON o.id = p.offering_id JOIN subjects s ON s.id = o.subject_id
    WHERE ${subjectId ?? null}::uuid IS NULL OR s.id = ${subjectId ?? null}::uuid
    GROUP BY s.id ORDER BY active DESC, s.name, s.id`
}

/** 2.1: the exams that close practice, the one with the latest end first. A demo exam closes nothing */
export const closingExams = async (tx: Tx, studentId: string, now: Date, subjectId?: string): Promise<OpenExamInfo[]> =>
  (await openExams(tx, studentId, now, subjectId)).filter((e) => e.type !== 'DEMO')

const fields = {
  id: true, subjectId: true, questionCount: true, createdAt: true, submittedAt: true, replacedAt: true, correct: true,
  subject: { select: { name: true } },
} satisfies Prisma.PracticeExamSelect
type Row = Prisma.PracticeExamGetPayload<{ select: typeof fields }>

export type PracticeState =
  | { state: 'CLOSED'; exam: OpenExamInfo }
  | { state: 'OPEN' | 'OVER'; row: Row }
  /** `details`: the questions and answers may still be shown (4.3) */
  | { state: 'SUBMITTED'; details: boolean; row: Row }

/**
 * The one decision about a practice exam, for pages and operations (2.5, 3.6, 4.3, 4.6, 7.7). It changes nothing (8.4).
 * Null: of another student, of a subject that is not allowed, or an ID that does not exist. All look the same (7.3).
 * An open exam comes first: from its start, every practice exam of the subject gives only its text, also a submitted one (7.8).
 * It never looks at exam questions or at `hidden_at`, so no answer can depend on them (4.4, 7.6).
 */
export async function practiceState(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticeState | null> {
  const row = await tx.practiceExam.findFirst({ where: { id, studentId }, select: fields })
  if (!row || (await practiceSubjects(tx, studentId, row.subjectId)).length === 0) return null
  const [exam] = await closingExams(tx, studentId, now, row.subjectId)
  if (exam) return { state: 'CLOSED', exam }
  if (row.submittedAt) return { state: 'SUBMITTED', details: !timeIsOver(row.submittedAt, now), row }
  return { state: row.replacedAt || timeIsOver(row.createdAt, now) ? 'OVER' : 'OPEN', row }
}

export type PracticeQuestionView = { place: number; text: string; options: { key: number; text: string }[]; chosen: number | null }
export type PracticePage =
  | { state: 'OPEN'; subject: string; questions: PracticeQuestionView[] }
  | { state: 'CLOSED'; exam: OpenExamInfo } | { state: 'OVER' } | { state: 'SUBMITTED' }

/** The texts in the version of the creation (3.8), without the ID of the question (7.5) */
export async function practiceTexts(tx: Tx, id: string): Promise<PracticeQuestionView[]> {
  const rows = await tx.practiceQuestion.findMany({
    where: { practiceExamId: id }, orderBy: { place: 'asc' },
    select: { place: true, optionKey: true, questionVersion: { select: { text: true, options: true, optionKeys: true } } },
  })
  return rows.map(({ place, optionKey, questionVersion: v }) =>
    ({ place, text: v.text, options: v.options.map((text, i) => ({ key: v.optionKeys[i], text })), chosen: optionKey }))
}

/** For the page with the questions */
export async function practicePage(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticePage | null> {
  const found = await practiceState(tx, studentId, id, now)
  if (!found) return null
  if (found.state === 'CLOSED') return { state: 'CLOSED', exam: found.exam }
  if (found.state !== 'OPEN') return { state: found.state }
  return { state: 'OPEN', subject: found.row.subject.name, questions: await practiceTexts(tx, id) }
}

export type Unfinished = { id: string; subjectId: string; subject: string; total: number; answered: number }
const PAGE = 20
/** 3.9, 4.7. The page "الاختبارات التدريبية". While an exam is open, the scores of its subject are null (7.8) */
export async function practiceList(tx: Tx, studentId: string, page: number, now: Date) {
  const subjects = await practiceSubjects(tx, studentId)
  const inSubjects = { studentId, subjectId: { in: subjects.map((s) => s.id) } }
  const closed = new Map<string, OpenExamInfo>()
  for (const e of await closingExams(tx, studentId, now)) if (!closed.has(e.subjectId)) closed.set(e.subjectId, e)
  const open = await tx.practiceExam.findMany({
    where: { ...inSubjects, submittedAt: null, replacedAt: null }, orderBy: { createdAt: 'desc' },
    select: { ...fields, _count: { select: { questions: { where: { optionKey: { not: null } } } } } },
  })
  const unfinished = open.filter((p) => !timeIsOver(p.createdAt, now)).map((p): Unfinished =>
    ({ id: p.id, subjectId: p.subjectId, subject: p.subject.name, total: p.questionCount, answered: p._count.questions }))
  const done = { ...inSubjects, submittedAt: { not: null } }
  const submitted = (await tx.practiceExam.findMany({
    where: done, orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }], take: PAGE, skip: (page - 1) * PAGE,
    select: { id: true, submittedAt: true, correct: true, questionCount: true, subjectId: true, subject: { select: { name: true } } },
  })).map((p) => ({ ...p, correct: closed.has(p.subjectId) ? null : p.correct }))
  return { subjects: subjects.map((s) => ({ ...s, exam: closed.get(s.id) ?? null })), unfinished, submitted, total: await tx.practiceExam.count({ where: done }) }
}
