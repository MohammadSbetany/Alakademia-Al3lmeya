import type { Prisma } from '@/generated/prisma/client'
import { timeIsOver } from '@/lib/practice/rules'
import { openExams, type OpenExamInfo } from './own-exams'
import { PER_PAGE, type Page } from './pages'

type Tx = Prisma.TransactionClient

// This file must never read the correct answers: tests/unit/answer-secrecy.test.ts checks this

export type PracticeSubject = { id: string; name: string; active: boolean }

/** 1.1, 1.2: the rule of offeringAccess() of academic-structure for whole subjects. Time in an earlier class counts too */
export async function practiceSubjects(tx: Tx, studentId: string, subjectId: string | null = null): Promise<PracticeSubject[]> {
  return tx.$queryRaw<PracticeSubject[]>`
    SELECT s.id, s.name, bool_or(p.active) AS active FROM (
      SELECT en.offering_id, en.ended_on IS NULL AND cm.ended_on IS NULL AND cm.result IS NULL AS active
      FROM enrollments en JOIN class_memberships cm ON cm.id = en.membership_id
      WHERE en.student_id = ${studentId}::uuid AND cm.mistake_action_id IS NULL
      UNION ALL
      SELECT en.offering_id, false
      FROM enrollment_moves mv
      JOIN enrollments en ON en.id = mv.enrollment_id
      JOIN class_memberships fm ON fm.id = mv.from_membership_id
      WHERE en.student_id = ${studentId}::uuid AND fm.mistake_action_id IS NULL
    ) p
    JOIN offerings o ON o.id = p.offering_id JOIN subjects s ON s.id = o.subject_id
    WHERE ${subjectId}::uuid IS NULL OR s.id = ${subjectId}::uuid
    GROUP BY s.id ORDER BY active DESC, s.name, s.id`
}

/** 2.1: the exams that close practice, the one with the latest end first. A demo exam closes nothing */
export const closingExams = async (tx: Tx, studentId: string, now: Date, subjectId?: string): Promise<OpenExamInfo[]> =>
  (await openExams(tx, studentId, now, subjectId)).filter(({ type }) => type !== 'DEMO')

const fields = {
  id: true, subjectId: true, questionCount: true, createdAt: true, submittedAt: true, replacedAt: true, score: true,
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

// ---------------------------------------------------------------- What the pages show

/** `place` is the only name of the question that the browser gets. `chosen` is a key, or null */
export type PracticeQuestionView = { place: number; text: string; options: { key: number; text: string }[]; chosen: number | null }

/** The texts in the version of the creation (3.8). Only after practiceState() */
export async function practiceTexts(tx: Tx, id: string): Promise<PracticeQuestionView[]> {
  const rows = await tx.practiceQuestion.findMany({
    where: { practiceExamId: id },
    orderBy: { place: 'asc' },
    select: { place: true, optionKey: true, questionId: true, version: true, questionVersion: { select: { text: true, options: true, optionKeys: true } } },
  })
  return rows.map(({ place, optionKey, questionId, version, questionVersion: { text, options, optionKeys } }) => ({
    place, questionId, version, text, options: options.map((option, i) => ({ key: optionKeys[i], text: option })), chosen: optionKey,
  }))
}

export type PracticePage =
  | { state: 'OPEN'; subject: string; questions: PracticeQuestionView[] }
  | { state: 'CLOSED'; exam: OpenExamInfo }
  | { state: 'OVER' | 'SUBMITTED' }

/** The page with the questions. Null: like practiceState() */
export async function practicePage(tx: Tx, studentId: string, id: string, now: Date): Promise<PracticePage | null> {
  const found = await practiceState(tx, studentId, id, now)
  if (!found || found.state === 'CLOSED') return found
  if (found.state !== 'OPEN') return { state: found.state }
  return { state: 'OPEN', subject: found.row.subject.name, questions: await practiceTexts(tx, id) }
}

/** 3.9, 4.7: the page "practice exams". While an exam is open, the scores of its subject are null (7.8). `page` is of the submitted ones */
export async function practiceList(tx: Tx, studentId: string, page: number, now: Date) {
  const subjects = await practiceSubjects(tx, studentId)
  const inSubjects = { studentId, subjectId: { in: subjects.map(({ id }) => id) } }
  const closed = new Map<string, OpenExamInfo>()
  for (const exam of await closingExams(tx, studentId, now)) {
    if (!closed.has(exam.subjectId)) closed.set(exam.subjectId, exam) // The first has the latest end
  }

  const open = await tx.practiceExam.findMany({
    where: { ...inSubjects, submittedAt: null, replacedAt: null },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    select: { ...fields, _count: { select: { questions: { where: { optionKey: { not: null } } } } } },
  })
  const done = { ...inSubjects, submittedAt: { not: null } }
  const total = await tx.practiceExam.count({ where: done })
  const pages = Math.max(1, Math.ceil(total / PER_PAGE))
  const current = Math.min(page, pages)
  const submitted = await tx.practiceExam.findMany({
    where: done, orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }], take: PER_PAGE, skip: (current - 1) * PER_PAGE, select: fields,
  })
  const items = submitted.map((p) => ({
    id: p.id, subjectId: p.subjectId, subject: p.subject.name, submittedAt: p.submittedAt, total: p.questionCount,
    score: closed.has(p.subjectId) ? null : p.score,
  }))
  return {
    subjects: subjects.map((subject) => ({ ...subject, exam: closed.get(subject.id) ?? null })),
    unfinished: open.filter(({ createdAt }) => !timeIsOver(createdAt, now)).map((p) => ({
      id: p.id, subjectId: p.subjectId, subject: p.subject.name, total: p.questionCount, answered: p._count.questions,
    })),
    submitted: { items, total, page: current, pages } satisfies Page<unknown>,
  }
}
export type PracticeList = Awaited<ReturnType<typeof practiceList>>

// ---------------------------------------------------------------- The reads and writes of the operations. Only inside byStudent()

export const practiceOwner = async (tx: Tx, id: string): Promise<string | null> =>
  (await tx.practiceExam.findUnique({ where: { id }, select: { studentId: true } }))?.studentId ?? null

/** How many the student created on this day, over all subjects (1.8, 1.9) */
export async function lastNumber(tx: Tx, studentId: string, day: Date): Promise<number> {
  const { _max } = await tx.practiceExam.aggregate({ where: { studentId, day }, _max: { dayNumber: true } })
  return _max.dayNumber ?? 0
}

export const findUnfinished = (tx: Tx, studentId: string, subjectId: string) =>
  tx.practiceExam.findFirst({
    where: { studentId, subjectId, submittedAt: null, replacedAt: null }, select: { id: true, createdAt: true },
  })

/** Ends it without a result, for good (1.11) */
export async function replacePractice(tx: Tx, id: string, now: Date): Promise<void> {
  await tx.practiceExam.update({ where: { id }, data: { replacedAt: now } })
}

type NewRow = Omit<Prisma.PracticeExamUncheckedCreateInput, 'questionCount' | 'questions'>
export async function insertPractice(tx: Tx, row: NewRow, picked: { id: string; version: number }[]): Promise<void> {
  await tx.practiceExam.create({ data: { ...row, questionCount: picked.length } })
  await tx.practiceQuestion.createMany({
    data: picked.map(({ id, version }, i) => ({ practiceExamId: row.id, place: i + 1, questionId: id, version })),
  })
}

export type PracticeAnswer = [place: number, optionKey: number]

/** Each place once. The result is how many of them exist */
export async function saveAnswers(tx: Tx, id: string, answers: PracticeAnswer[]): Promise<number> {
  if (answers.length === 0) return 0
  return tx.$executeRaw`
    UPDATE practice_questions p SET option_key = n.option_key
    FROM unnest(${answers.map(([place]) => place)}::smallint[], ${answers.map(([, key]) => key)}::smallint[]) n (place, option_key)
    WHERE p.practice_exam_id = ${id}::uuid AND p.place = n.place`
}

export async function endPractice(tx: Tx, id: string, submittedAt: Date, score: number): Promise<void> {
  await tx.practiceExam.update({ where: { id }, data: { submittedAt, score } })
}
