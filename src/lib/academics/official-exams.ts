import { insertOfficialExams } from '@/lib/db/queries/exam-changes'
import { recordChange, type Change } from './change'

/**
 * 7.1 of spec 6: every new offering gets its midterm and its final, as drafts with 40%. Called in the transaction that
 * inserts the offering. It is here and not in lib/exams, because lib/academics never imports lib/exams.
 */
export async function createOfficialExams(c: Change, offeringId: string): Promise<void> {
  const exams = await insertOfficialExams(c.tx, offeringId, c.now)
  await recordChange(
    c,
    exams.map(({ id, type, percentage }) => ({
      action: 'exam_created',
      details: { examId: id, offeringId, type, percentage: percentage.toString() },
    }))
  )
}
