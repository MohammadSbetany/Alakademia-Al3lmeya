import { toColumn } from '@/lib/academics/calendar'
import { fail, type ChangeContext, type Outcome } from '@/lib/academics/change'
import * as rows from '@/lib/db/queries/practice-exams'
import { pickForPractice } from '@/lib/db/queries/practice-questions'
import { MIN_QUESTIONS, timeIsOver } from './rules'
import { byStudent, closedBy } from './student'

// Separate from operations.ts, which reads the correct answers: the student page with the list uses this file

export type NewPractice = { id: string; subjectId: string; count: number; ends: string | null }
export type Created = { id: string } | { ask: 'FEWER'; count: number } | { ask: 'UNFINISHED'; unfinishedId: string }

/**
 * `id` comes from the form, so sending it twice creates one. An `ask` saves nothing: the student confirms FEWER by sending
 * this count, and UNFINISHED by sending the ID of the practice exam that ends in `ends`. `limit`: for one day (1.8).
 */
export const createPractice = (ctx: ChangeContext, limit: number, input: NewPractice): Promise<Outcome<Created>> =>
  byStudent<Created>(ctx, async (c, studentId) => {
    const { id, subjectId, count, ends } = input
    if ((await rows.practiceSubjects(c.tx, studentId, subjectId)).length === 0) return fail('auth.actionForbidden')
    const [exam] = await rows.closingExams(c.tx, studentId, c.now, subjectId)
    if (exam) return closedBy(exam)
    const owner = await rows.practiceOwner(c.tx, id)
    if (owner) return owner === studentId ? { success: true, data: { id } } : fail('auth.actionForbidden')

    const day = toColumn(c.today)
    const before = await rows.lastNumber(c.tx, studentId, day)
    if (before >= limit) return { ...fail('practice.dayLimit'), params: { count: String(limit) } }

    const picked = await pickForPractice(c.tx, subjectId, count)
    if (picked.length < MIN_QUESTIONS) return fail('practice.notEnough')
    if (picked.length < count) return { success: true, data: { ask: 'FEWER', count: picked.length } }

    const old = await rows.findUnfinished(c.tx, studentId, subjectId)
    if (old) {
      if (!timeIsOver(old.createdAt, c.now) && old.id !== ends) return { success: true, data: { ask: 'UNFINISHED', unfinishedId: old.id } }
      await rows.replacePractice(c.tx, old.id, c.now)
    }
    await rows.insertPractice(c.tx, { id, studentId, subjectId, day, dayNumber: before + 1, createdAt: c.now }, picked)
    return { success: true, data: { id } }
  })
