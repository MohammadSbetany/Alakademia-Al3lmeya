import { toColumn } from '@/lib/academics/calendar'
import { DONE, fail, recordChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { ownExam } from '@/lib/db/queries/own-exams'
import { practiceState } from '@/lib/db/queries/practice-exams'
import * as rows from '@/lib/db/queries/report-question'
import { cleanText, isBlank, lengthOf } from '@/lib/question-bank/text'
import { MAX_REPORT, REPORTS_PER_DAY } from './rules'
import { byStudent, closedBy } from './student'

export type NewReport = { practiceExamId: string; place: number; text: string }

/** 5.5: only while the student can see the details */
export const reportQuestion = (ctx: ChangeContext, input: NewReport): Promise<Outcome<null>> =>
  byStudent<null>(ctx, async (c, studentId) => {
    const found = await practiceState(c.tx, studentId, input.practiceExamId, c.now)
    if (found?.state === 'CLOSED') return closedBy(found.exam)
    if (found?.state !== 'SUBMITTED') return fail('auth.actionForbidden')
    if (!found.details) return fail('practice.detailsGone')
    const question = await rows.findReported(c.tx, input.practiceExamId, input.place)
    if (!question) return fail('auth.actionForbidden')
    return saveReport(c, studentId, { ...question, subjectId: found.row.subjectId }, input.text)
  })

/** `questionId` is the question in this exam, as the page of the result has it, never the ID in the bank */
export type NewExamReport = { examId: string; questionId: string; text: string }

/** 5.8: only while the page of this exam shows the result to a student who took it. Everything else gets the same answer */
export const reportExamQuestion = (ctx: ChangeContext, input: NewExamReport): Promise<Outcome<null>> =>
  byStudent<null>(ctx, async (c, studentId) => {
    const exam = await ownExam(c.tx, studentId, input.examId, c.now)
    const took = exam?.state === 'VISIBLE' && exam.lastId !== null
    const question = took ? await rows.findReportedInExam(c.tx, exam.id, input.questionId) : null
    if (!question) return fail('auth.actionForbidden')
    return saveReport(c, studentId, question, input.text)
  })

type Reported = { questionId: string; version: number; subjectId: string; examId?: string }

/** 5.2, 5.4, 5.6, 8.1. byStudent() puts all reports of one student in a row, from practice and from exams */
async function saveReport(c: Change, studentId: string, { subjectId, ...question }: Reported, typed: string): Promise<Outcome<null>> {
  // PostgreSQL cannot store it, and no keyboard sends it
  if (typed.includes('\0') || !typed.isWellFormed()) return fail('academics.staleData')
  const text = cleanText(typed)
  if (isBlank(text)) return fail('questionReports.textRequired', 'text')
  if (lengthOf(text) > MAX_REPORT) return fail('questionBank.tooLong', 'text')
  if (await rows.hasReported(c.tx, studentId, question)) return fail('questionReports.already')
  const day = toColumn(c.today)
  if ((await rows.countReports(c.tx, studentId, day)) >= REPORTS_PER_DAY) return fail('questionReports.dayLimit')

  const id = await rows.insertReport(c.tx, { ...question, studentId, day, text, createdAt: c.now })
  const { questionId, examId } = question
  await recordChange(c, [{ action: 'question_reported', details: { subjectId, questionId, reportIds: [id], ...(examId && { examId }) } }])
  return DONE
}
