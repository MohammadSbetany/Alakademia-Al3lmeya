import { z } from 'zod'
import { pageNumber } from '@/lib/academics'
import { db } from '@/lib/db'
import {
  askedIntroQuestions, attemptClasses, attemptList, attemptStudent, introAnswerList, introAnswersOf, staffAttempt,
  studentAttempts,
} from '@/lib/db/queries/exam-results'
import type { Viewer } from '@/lib/db/queries/question-bank'

// What admin and teachers see of the attempts (Requirement 12) and of the answers before the exam (18.8).
// The role of the viewer is checked by the page. The right of a teacher is inside every query (14.4)

const uuid = z.uuid()
const optionalId = uuid.optional().catch(undefined)
const listView = z.object({
  class: optionalId,
  state: z.enum(['NOT_YET', 'MISSED', 'RUNNING', 'SUBMITTED', 'TIME']).optional().catch(undefined),
  page: pageNumber,
})
export type AttemptView = z.infer<typeof listView>

/** The address of the list, also from a form with other values. Without the search, because it is the name of a student */
export function attemptListPath(area: 'admin' | 'teacher', examId: string, query: Record<string, unknown>) {
  const { class: classId, state, page } = listView.parse(query)
  const filters = new URLSearchParams({
    ...(classId && { class: classId }), ...(state && { state }), ...(page > 1 && { page: String(page) }),
  })
  return `/${area}/exams/${examId}${filters.size > 0 ? `?${filters}` : ''}#attempts`
}

/** Anybody who is not admin is asked for as a teacher, so a wrong role gets nothing */
const asking = (viewer: Viewer) => ({ teacherId: viewer.role === 'ADMIN' ? null : viewer.id })

/** 12.1, for the page of an exam. `examId` is one that the viewer may open. `search` comes from its cookie */
export async function getAttemptList(viewer: Viewer, examId: string, query: Record<string, unknown>, search = '') {
  const now = new Date()
  const view = listView.parse(query)
  const who = asking(viewer)
  const list = await attemptList(db, examId, { ...who, search, classId: view.class, state: view.state, page: view.page }, now)
  const introAnswers = viewer.role === 'ADMIN' && (await askedIntroQuestions(db, examId)).length > 0
  return { search, view: { ...view, page: list.page }, list, classes: await attemptClasses(db, examId, who), introAnswers }
}

/**
 * 12.3 to 12.5: the attempts of one student in one exam, the newest first; a teacher gets only the counting one.
 * Null: wrong IDs, no attempt, or no right to it
 */
export async function getStudentExamAttempts(viewer: Viewer, examId: string, studentId: string) {
  if (!uuid.safeParse(examId).success || !uuid.safeParse(studentId).success) return null
  const now = new Date()
  const who = asking(viewer)
  const student = await attemptStudent(db, examId, studentId, who)
  if (!student) return null
  const found = await studentAttempts(db, { studentId, examId }, who, now)
  const attempts = []
  for (const { id } of found) {
    const attempt = await staffAttempt(db, id, who, now)
    if (!attempt) continue // The right ended between the two queries
    // 18.8: only admin. 12.3: while it runs, only the data of 12.2
    const intro = viewer.role === 'ADMIN' && attempt.endedAt ? await introAnswersOf(db, id) : []
    attempts.push({ ...attempt, intro })
  }
  return attempts.length > 0 ? { student, attempts } : null
}

/** 12.6: every attempt of one student, for the academic record. Only admin */
export async function getRecordAttempts(viewer: Viewer, studentId: string) {
  if (viewer.role !== 'ADMIN' || !uuid.safeParse(studentId).success) return []
  return studentAttempts(db, { studentId }, asking(viewer), new Date())
}

/** 18.8. Only admin. Null: not admin, or a wrong ID of an exam */
export async function getIntroAnswerPage(viewer: Viewer, examId: string, query: Record<string, unknown>) {
  if (viewer.role !== 'ADMIN' || !uuid.safeParse(examId).success) return null
  const view = z.object({ question: optionalId, class: optionalId, page: pageNumber }).parse(query)
  const questions = await askedIntroQuestions(db, examId)
  // A question of another exam, or none: the first one of this exam
  const question = questions.find((row) => row.id === view.question) ?? questions[0]
  const answers = question ? await introAnswerList(db, question.id, { classId: view.class, page: view.page }) : null
  const classes = await attemptClasses(db, examId, asking(viewer))
  return { questions, question, classId: view.class, answers, classes }
}
