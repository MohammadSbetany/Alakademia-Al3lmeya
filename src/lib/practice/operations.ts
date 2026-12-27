import { fail, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { endPractice, practiceState, saveAnswers, type PracticeAnswer } from '@/lib/db/queries/practice-exams'
import { countCorrect } from '@/lib/db/queries/practice-results'
import { byStudent, closedBy } from './student'

// Reads the correct answers for the score, so no student page may import this file

export type Saved = { state: 'OPEN' | 'SUBMITTED' }

/**
 * A save never reads the correct answers, and no answer says whether something is right (7.5).
 * `submit` saves the choices of the page and ends the practice exam in one change. The score is only on the result page.
 */
export const savePractice = (
  ctx: ChangeContext,
  { id, answers, submit }: { id: string; answers: PracticeAnswer[]; submit: boolean }
): Promise<Outcome<Saved>> =>
  byStudent<Saved>(ctx, async (c, studentId) => {
    const found = await practiceState(c.tx, studentId, id, c.now)
    if (!found) return fail('auth.actionForbidden')
    if (found.state === 'CLOSED') return closedBy(found.exam) // 4.6: also the second sending of a submission
    if (found.state === 'SUBMITTED') return submit ? { success: true, data: { state: 'SUBMITTED' } } : fail('academics.staleData') // 3.5
    if (found.state === 'OVER') return fail('practice.over')

    // A place that this practice exam does not have
    if ((await saveAnswers(c.tx, id, answers)) !== answers.length) return fail('auth.actionForbidden')
    if (!submit) return { success: true, data: { state: 'OPEN' } }
    await endPractice(c.tx, id, c.now, await countCorrect(c.tx, id))
    return { success: true, data: { state: 'SUBMITTED' } }
  })
