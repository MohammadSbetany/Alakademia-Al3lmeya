import { offeringAccess } from '@/lib/academics/access'
import { DONE, fail, runChange, type Op } from '@/lib/academics/change'
import { findVisibleExam, hasRequest, insertRequest } from '@/lib/db/queries/makeups'
import { lockExam, logExam } from './access'
import { checkNote } from './note'
import { requestDeadline } from './rules'

// The only operation of a student. The exam page of the student imports this file directly, so nothing in here may
// reach a file that reads the correct answers: tests/unit/answer-secrecy.test.ts checks this

/** 11.6 and 11.7. Every exam that is not an own one gets the same answer, also a draft and one that does not exist */
export const requestMakeup: Op<{ examId: string; reason: string }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    if (c.role !== 'STUDENT') return fail('auth.actionForbidden')
    const studentId = c.actorId!
    const found = await findVisibleExam(c.tx, input.examId)
    const access = found && (await offeringAccess(c.tx, studentId, found.offeringId))
    if (access?.status !== 'CURRENT' && access?.status !== 'FINISHED') return fail('auth.actionForbidden')
    const reason = checkNote(input.reason)
    if (!reason.ok) return fail(reason.error, 'reason')
    if (reason.text === null) return fail('academics.reasonRequired', 'reason')

    const refusal = async (exam: Parameters<typeof requestDeadline>[0]) => {
      if (await hasRequest(c.tx, input.examId, studentId)) return fail('makeups.alreadySent')
      return c.now >= requestDeadline(exam) ? fail('makeups.tooLate') : null
    }
    // Also before the lock, because the starts and saves of all students wait for it: one student must not be able to
    // stop them again and again
    const early = await refusal(found!)
    if (early) return early
    const exam = await lockExam(c, input.examId)
    if (!exam.publishedAt || exam.cancelledAt) return fail('auth.actionForbidden') // Changed during the wait
    const late = await refusal(exam)
    if (late) return late
    const requestId = await insertRequest(c.tx, { examId: exam.id, studentId, reason: reason.text, createdAt: c.now })
    await logExam(c, 'makeup_requested', exam, { requestId, studentId }) // Never the reason (11.11)
    return DONE
  }, null)
