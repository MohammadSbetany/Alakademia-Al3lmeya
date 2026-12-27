import { toColumn } from '@/lib/academics/calendar'
import { DONE, fail, readClock, recordChange, runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { practiceState } from '@/lib/db/queries/practice-exams'
import * as rows from '@/lib/db/queries/question-reports'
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

    // PostgreSQL cannot store it, and no keyboard sends it
    if (input.text.includes('\0') || !input.text.isWellFormed()) return fail('academics.staleData')
    const text = cleanText(input.text)
    if (isBlank(text)) return fail('questionReports.textRequired', 'text')
    if (lengthOf(text) > MAX_REPORT) return fail('questionBank.tooLong', 'text')
    if (await rows.hasReported(c.tx, studentId, question)) return fail('questionReports.already')
    const day = toColumn(c.today)
    if ((await rows.countReports(c.tx, studentId, day)) >= REPORTS_PER_DAY) return fail('questionReports.dayLimit')

    const id = await rows.insertReport(c.tx, { ...question, studentId, day, text, createdAt: c.now })
    const details = { subjectId: found.row.subjectId, questionId: question.questionId, reportIds: [id] }
    await recordChange(c, [{ action: 'question_reported', details }])
    return DONE
  })

export type ReportsClosed = { questionId: string; reportIds: string[]; closed: boolean }

/** 6.5, 6.6: closes or opens exactly the reports that admin saw. One that arrived later is not in the list, so it stays open */
export const setReportsClosed = (ctx: ChangeContext, { questionId, reportIds, closed }: ReportsClosed): Promise<Outcome<null>> =>
  runChange<null>(ctx, async (c) => {
    if (c.role !== 'ADMIN' || !c.actorId) return fail('auth.actionForbidden')
    const found = await rows.lockReports(c.tx, questionId, reportIds)
    readClock(c)
    if (found.length !== reportIds.length) return fail('academics.staleData')
    const ids = found.filter((report) => report.closed !== closed).map(({ id }) => id)
    if (ids.length === 0) return DONE // Sent twice, or another admin was faster

    await rows.closeReports(c.tx, ids, closed ? { at: c.now, byId: c.actorId } : null)
    const action = closed ? 'question_reports_closed' : 'question_reports_reopened'
    await recordChange(c, [{ action, details: { subjectId: found[0].subjectId, questionId: found[0].questionId, reportIds: ids } }])
    return DONE
  }, null)
