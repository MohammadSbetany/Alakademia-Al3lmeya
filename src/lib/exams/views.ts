import { db } from '@/lib/db'
import { countFollowUp, examChoices, findExamPage, findExams, withCurrentSemester } from '@/lib/db/queries/exam-pages'
import type { Viewer } from '@/lib/db/queries/question-bank'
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

/** 13.2: the number on the admin dashboard */
export const getFollowUpCount = (viewer: Viewer) => countFollowUp(db, viewer, new Date())

/** Null: a wrong ID, or an exam that this teacher may not open */
export const getExamPage = (viewer: Viewer, id: string) => findExamPage(db, viewer, id, new Date())
