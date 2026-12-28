import { db } from '@/lib/db'
import { startedStudents } from '@/lib/db/queries/exam-attempts'
import { introQuestions } from '@/lib/db/queries/exam-intro'
import { copySources, countFollowUp, countRequests, makeupRequests, makeupStudents, examChoices, findExam, findExamPage, findExams, findShuffling, teacherWork, withCurrentSemester } from '@/lib/db/queries/exam-pages'
import { otherVersionInBank } from '@/lib/db/queries/exam-questions'
import { studentQuestions } from '@/lib/db/queries/exam-view'
import { bankPage, bankRows, randomQuestions, type Viewer } from '@/lib/db/queries/question-bank'
import { readBankView } from '@/lib/question-bank/filter'
import type { Difficulty } from '@/lib/question-bank/content'
import { readExamsView } from './filter'

// What the pages of the exams show. Every query has the right of the viewer inside (14.3)

export async function getExamList(viewer: Viewer, query: Record<string, unknown>) {
  const now = new Date()
  const area = viewer.role === 'ADMIN' ? 'admin' : 'teacher'
  let view = readExamsView(area, query)
  if (area === 'admin') view = { ...view, ...(await withCurrentSemester(db, view, now)) }
  const choices = await examChoices(db, viewer, view.year)
  // A class of another year, left in the form when the year was changed, would only empty the list
  if (view.class && !choices.classes.some((row) => row.id === view.class)) view = { ...view, class: undefined }
  const found = await findExams(db, viewer, view, { page: view.page, now })
  return { ...found, view: { ...view, page: found.page }, choices }
}

/** 13.5: the exams of one offering, for its page. A teacher who does not teach it gets none */
export const getOfferingExams = (viewer: Viewer, offeringId: string, query: Record<string, unknown>) =>
  findExams(db, viewer, { offeringId }, { page: readExamsView('teacher', { page: query.exams }).page, now: new Date() })

/** 13.2: the number on the admin dashboard */
export const getFollowUpCount = (viewer: Viewer) => countFollowUp(db, viewer, new Date())

/** For the main page of a teacher */
export const getTeacherWork = (teacherId: string) => teacherWork(db, teacherId, new Date())

/** Null: a wrong ID, or an exam that this teacher may not open */
export async function getExamPage(viewer: Viewer, id: string) {
  const exam = await findExamPage(db, viewer, id, new Date())
  if (!exam) return null
  // 11.2: a makeup exam only for a published exam. makeupStudents() gives a teacher nothing
  const open = exam.state !== 'DRAFT' && exam.state !== 'CANCELLED'
  return {
    ...exam,
    otherInBank: exam.started ? await otherVersionInBank(db, id) : [],
    students: open ? await makeupStudents(db, viewer, id, new Date()) : [],
  }
}

/** 11.9. Nothing for a teacher */
export const getMakeupRequests = (viewer: Viewer, query: Record<string, unknown>) =>
  makeupRequests(db, viewer, readExamsView('teacher', query).page)

/** 11.9: the number on the admin dashboard */
export const getRequestCount = (viewer: Viewer) => countRequests(db, viewer)

/**
 * The exam whose questions this person may change now, for the page that adds them. Null as in getExamPage().
 * `locked`: cancelled, or a teacher after the first start (10.1)
 */
async function examToFill(viewer: Viewer, id: string, now: Date) {
  const exam = await findExam(db, viewer, id, now)
  if (!exam) return null
  const locked = exam.state === 'CANCELLED' || (viewer.role !== 'ADMIN' && (await startedStudents(db, id)).length > 0)
  return { exam, locked }
}

/** 8.1 to 8.6 */
export async function getAddPage(viewer: Viewer, id: string, query: Record<string, unknown>, search: string) {
  const now = new Date()
  const found = await examToFill(viewer, id, now)
  if (!found) return null
  const view = readBankView(query)
  const { page, difficulty, used, mine } = view
  // Without hidden ones (8.1)
  const bank = await bankPage(db, found.exam.subjectId, { difficulty, used, mine, search, hidden: false }, viewer, {
    page, now, examId: id,
  })
  return { ...found, bank, view: { difficulty, used, mine, page: bank.page }, sources: await copySources(db, viewer, id) }
}

/** 8.2 to 8.4. Null as in examToFill(), also for a locked exam */
export async function pickRandomQuestions(
  viewer: Viewer,
  { examId, includeUsed, counts }: { examId: string; includeUsed: boolean; counts: Record<Difficulty, number> }
) {
  const now = new Date()
  const found = await examToFill(viewer, examId, now)
  if (!found || found.locked) return null
  const picked = await randomQuestions(db, viewer, { examId, includeUsed, counts })
  if ('available' in picked) return picked
  return { rows: await bankRows(db, picked.ids, viewer, { examId, now }) }
}

/** 9.10. Null as in getExamPage(). The questions are those of the students, without answers, and no attempt is made */
export async function getPreview(viewer: Viewer, id: string) {
  const exam = await findExam(db, viewer, id, new Date())
  if (!exam) return null
  const { shuffleQuestions, shuffleOptions } = await findShuffling(db, id)
  return { exam, shuffleQuestions, shuffleOptions, intro: await introQuestions(db, id), questions: await studentQuestions(db, id) }
}
