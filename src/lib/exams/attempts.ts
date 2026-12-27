import { randomUUID } from 'node:crypto'
import { fail, readClock, recordChange, runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import * as rows from '@/lib/db/queries/exam-attempts'
import { ownExam } from '@/lib/db/queries/own-exams'
import { formatDate, formatTime } from '@/lib/i18n'
import { shareExam } from './access'
import { shuffled } from './attempt-rules'
import { checkIntroAnswers, type IntroAnswerInput } from './intro-answers'

// What a student does in an exam. Lock order: the user, the exam (FOR SHARE), the attempts of this student. So students
// never wait for each other, and a change of the exam waits for all of them (§5 of the design).

/** `arrivedAt`: when the whole request had reached the server. It decides what is late, not the wait for a lock (3.2) */
type Arrival = { arrivedAt: Date }

type Place = { id: string; examId: string; offeringId: string; makeupId: string | null }
/** 16.2 */
const idsOf = ({ id, examId, offeringId, makeupId }: Place) => ({
  attemptId: id, examId, offeringId, ...(makeupId && { makeupId }),
})

// ---- Start (Requirements 2, 9 and 18) ----

export function startAttempt(
  ctx: ChangeContext,
  input: Arrival & { examId: string; intro: IntroAnswerInput[] }
): Promise<Outcome<{ attemptId: string }>> {
  return runChange(ctx, async (c) => {
    if (c.role !== 'STUDENT') return fail('auth.actionForbidden')
    const studentId = c.actorId!
    // From here nobody changes the exam, its questions, makeup exams or questions before the exam (2.9)
    await shareExam(c, input.examId)
    await rows.lockOwnAttempts(c.tx, input.examId, studentId)
    readClock(c)

    const own = await ownExam(c.tx, studentId, input.examId, c.now)
    if (!own) return fail('auth.forbidden')
    const { id: examId, offeringId, makeupId } = own
    if (own.hereId) {
      if (own.hereId !== own.runningId) return fail('examTaking.alreadySent')
      return { success: true, data: { attemptId: own.hereId } }
    }
    if (own.startsAt > input.arrivedAt) {
      const params = { date: formatDate(own.startsAt), time: formatTime(own.startsAt) }
      return { ...fail('examTaking.notStarted'), params }
    }
    if (!own.canStart) return fail('examTaking.over')

    const intro = checkIntroAnswers(await rows.currentIntro(c.tx, examId), input.intro)
    if (!intro.success) return intro

    const { questionIds, shuffleQuestions, shuffleOptions } = await rows.findStartOrder(c.tx, examId)
    const id = randomUUID()
    const deadline = Math.min(c.now.getTime() + own.durationMinutes * 60_000, own.endsAt.getTime()) // 3.1
    const isNew = await rows.insertAttempt(c.tx, {
      id, examId, studentId, makeupId,
      enrollmentId: own.enrollmentId,
      startedAt: c.now,
      endsAt: new Date(deadline),
      endsSetAt: c.now,
      questionOrder: shuffleQuestions ? shuffled(questionIds) : questionIds,
      optionSeed: shuffleOptions ? randomUUID() : null,
    })
    if (!isNew) {
      // The same start on another connection was faster (2.7)
      const first = await rows.findAttemptIn(c.tx, { examId, studentId, makeupId })
      return { success: true, data: { attemptId: first!.id } }
    }
    await rows.insertIntroAnswers(c.tx, id, intro.data)
    // Only the start of a makeup exam can find one (9.3)
    const endedAttemptId = await rows.replaceRunning(c.tx, { examId, studentId, newId: id, now: c.now })
    const details = { ...idsOf({ id, examId, offeringId, makeupId }), ...(endedAttemptId && { endedAttemptId }) }
    await recordChange(c, [{ action: 'exam_attempt_started', details }])
    return { success: true, data: { attemptId: id } }
  }, null)
}
