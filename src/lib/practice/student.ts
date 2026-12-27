import { fail, runChange, type Change, type ChangeContext, type Outcome } from '@/lib/academics/change'
import type { OpenExamInfo } from '@/lib/db/queries/own-exams'
import { formatDate, formatTime } from '@/lib/i18n'
import { examName } from './rules'

/**
 * Every change of a student in this spec. Lock order: the practice exams of this student, the row of the student.
 * Nothing of the bank or of an exam is locked. The first lock puts all requests of one student in a row, so the limits,
 * "one unfinished" and "submitted once" need nothing else. runChange() reads `c.now` after both locks: this time decides
 * whether an exam is open, and it is the time that is saved (7.8).
 */
export const byStudent = <T>(ctx: ChangeContext, work: (c: Change, studentId: string) => Promise<Outcome<T>>): Promise<Outcome<T>> =>
  runChange<T>(
    ctx,
    async (c) => (c.role === 'STUDENT' && c.actorId ? work(c, c.actorId) : fail('auth.actionForbidden')),
    ctx.actor === 'automatic' ? null : `practice:${ctx.actor.id}`
  )

/** 2.5 */
export const closedBy = (exam: OpenExamInfo) => ({
  ...fail('practice.openExam'),
  params: { exam: examName(exam), date: formatDate(exam.endsAt), time: formatTime(exam.endsAt) },
})
