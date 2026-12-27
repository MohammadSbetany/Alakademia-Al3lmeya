import { db } from '@/lib/db'
import { findExam, findExamPage, findExams } from '@/lib/db/queries/exam-pages'
import type { Viewer } from '@/lib/db/queries/question-bank'
import { messages } from '@/lib/i18n'

// 16.5: the choice of the exam to copy from, and its questions. Only reads, for admin

/** The exams of the same subject, or of all subjects, the latest semester first. Null: a wrong ID */
export async function introSources(v: Viewer, examId: string, allSubjects: boolean, page: number) {
  const now = new Date()
  const exam = await findExam(db, v, examId, now)
  if (!exam) return null
  const found = await findExams(db, v, allSubjects ? {} : { subject: exam.subjectId }, { page, now })
  const rows = found.rows
    .filter((row) => row.id !== examId)
    .map(({ id, type, name, subject, semester, year }) => ({
      id,
      label: [
        name ? `${messages.exams.type[type]}: ${name}` : messages.exams.type[type],
        subject,
        `${messages.academics.semester[semester]} ${year}`,
      ].join(messages.ui.listSeparator),
    }))
  return { rows, page: found.page, pages: found.pages }
}

/** Without the IDs of the rows: in another exam they are new questions */
export async function introOf(v: Viewer, examId: string) {
  const exam = await findExamPage(db, v, examId, new Date())
  return exam && { questions: exam.intro.map(({ type, text, boxes, required }) => ({ type, text, boxes, required })) }
}
