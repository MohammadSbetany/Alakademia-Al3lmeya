import { DONE, fail, readClock, recordChange, runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import * as rows from '@/lib/db/queries/question-reports'

// Only for admin. The report of a student is in report-question.ts, which reaches no correct answer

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
