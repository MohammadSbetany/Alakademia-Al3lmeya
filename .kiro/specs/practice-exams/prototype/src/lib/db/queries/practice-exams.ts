import type { Prisma } from '@/generated/prisma/client'
import { hebronDay } from '@/lib/academics/calendar'
import { timeIsOver } from '@/lib/practice/rules'
import { openExams, type OpenExamInfo } from './own-exams'
import { allAllowed, type Shown } from './practice-questions'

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
  questions: { select: { place: true, questionId: true, version: true, optionKey: true }, orderBy: { place: 'asc' } },
} satisfies Prisma.PracticeExamSelect
type Row = Prisma.PracticeExamGetPayload<{ select: typeof fields }>

export type PracticeState =
  | { state: 'OPEN' | 'OVER'; row: Row }
  | { state: 'CLOSED'; exam: OpenExamInfo; row: Row }
  /** `details`: whether the questions and answers may be shown now (4.3, 4.4, 2.5) */
  | { state: 'SUBMITTED'; details: 'SHOWN' | 'GONE' | OpenExamInfo; row: Row }

/**
 * The one decision about a practice exam, for pages and operations (3.6, 3.7, 4.3 to 4.6, 7.7). It changes nothing (8.4).
 * Null: of another student, of a subject that is not allowed, or an ID that does not exist. All look the same (7.3).
 * An open exam is asked first: while it is open, nothing says whether the questions are still allowed.
 */
export async function practiceState(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticeState | null> {
  const row = await tx.practiceExam.findFirst({ where: { id, studentId }, select: fields })
  if (!row || (await practiceSubjects(tx, studentId, row.subjectId)).length === 0) return null
  const [exam] = await closingExams(tx, studentId, now, row.subjectId)
  const allowed = () => allAllowed(tx, row.subjectId, studentId, row.questions as Shown[], now, hebronDay(now))
  if (row.submittedAt) {
    if (exam) return { state: 'SUBMITTED', details: exam, row }
    return { state: 'SUBMITTED', details: !timeIsOver(row.submittedAt, now) && await allowed() ? 'SHOWN' : 'GONE', row }
  }
  if (row.replacedAt) return { state: 'OVER', row }
  if (exam) return { state: 'CLOSED', exam, row }
  return { state: !timeIsOver(row.createdAt, now) && await allowed() ? 'OPEN' : 'OVER', row }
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

/** For the page with the questions. Call it in one REPEATABLE READ transaction, so the check and the texts are of the same moment */
export async function practicePage(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticePage | null> {
  const found = await practiceState(tx, studentId, id, now)
  if (!found) return null
  if (found.state === 'CLOSED') return { state: 'CLOSED', exam: found.exam }
  if (found.state !== 'OPEN') return { state: found.state }
  return { state: 'OPEN', subject: found.row.subject.name, questions: await practiceTexts(tx, id) }
}

export type Unfinished = { id: string; subjectId: string; subject: string; total: number; answered: number }
const PAGE = 20
/** 3.9, 4.7. The page "الاختبارات التدريبية" */
export async function practiceList(tx: Tx, studentId: string, page: number, now: Date) {
  const subjects = await practiceSubjects(tx, studentId)
  const inSubjects = { studentId, subjectId: { in: subjects.map((s) => s.id) } }
  const closed = new Map<string, OpenExamInfo>()
  for (const e of await closingExams(tx, studentId, now)) if (!closed.has(e.subjectId)) closed.set(e.subjectId, e)
  const open = await tx.practiceExam.findMany({
    where: { ...inSubjects, submittedAt: null, replacedAt: null }, select: fields, orderBy: { createdAt: 'desc' },
  })
  const unfinished: Unfinished[] = []
  for (const p of open) {
    // While an exam is open, the row stays in the list, also when its questions are not allowed: its absence would say so
    if (timeIsOver(p.createdAt, now)) continue
    if (!closed.has(p.subjectId) && !(await allAllowed(tx, p.subjectId, studentId, p.questions as Shown[], now, hebronDay(now)))) continue
    unfinished.push({ id: p.id, subjectId: p.subjectId, subject: p.subject.name, total: p.questionCount, answered: p.questions.filter((q) => q.optionKey !== null).length })
  }
  const done = { ...inSubjects, submittedAt: { not: null } }
  const submitted = await tx.practiceExam.findMany({
    where: done, orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }], take: PAGE, skip: (page - 1) * PAGE,
    select: { id: true, submittedAt: true, correct: true, questionCount: true, subject: { select: { name: true } } },
  })
  return { subjects: subjects.map((s) => ({ ...s, exam: closed.get(s.id) ?? null })), unfinished, submitted, total: await tx.practiceExam.count({ where: done }) }
}
