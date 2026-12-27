import { stopFor, type Change, type Outcome } from '@/lib/academics/change'
import type { WarningGroup } from '@/lib/academics/warnings'
import { affectedEnrollments, hasOpenRelease } from '@/lib/db/queries/grade-changes'
import { withGradeEffects } from '@/lib/grades/effects'
import type { LockedExam } from './access'

// Not in access.ts: the student side uses that file, and must never reach the grades (tests/unit/answer-secrecy.test.ts)

type Options = {
  groups?: WarningGroup[]
  confirmed: string[]
  /**
   * For a change that adds and takes away no part: are the results released? Before that no grade uses them (grades 3.3), so
   * nothing is compared. This is most of the work on exams, and other changes of the subject wait for it
   */
  released?: boolean
  /** Final grades stay as they are (grades 3.3, 3.7): the change only hides the result of a student for some time */
  keepsFinal?: boolean
}

/**
 * In place of stopFor() around every change of an exam that can change a grade (grades 2.5, 2.10, 7.4). Its own warnings and
 * W49 to W52 are one dialog. A demo exam is no part of a grade. A teacher gets only the warnings of the exam, because the
 * others have names and grades of students: W35 stops a teacher before a content that counts could change
 */
export async function withExamEffects<T, Other extends { success: false } = never>(
  c: Change,
  exam: { id: string; offeringId: string; type: string },
  { groups = [], confirmed, released = true, keepsFinal = false }: Options,
  change: () => Promise<Outcome<T> | Other>,
  /** Writes the audit entry of the exam. It gets the confirmed warnings about the whole action, those of one student are in their entry */
  log: (groups: WarningGroup[], saved: T) => Promise<void>
): Promise<Outcome<T> | Other> {
  if (c.role === 'ADMIN' && exam.type !== 'DEMO' && released) {
    const general = (all: WarningGroup[], saved: T) => log(all.filter(({ student }) => student === null), saved)
    const options = { groups, confirmed, refresh: keepsFinal ? [] : [exam.id], recalculated: true, log: general }
    return withGradeEffects<T, Other>(c, { offeringId: exam.offeringId }, options, change)
  }
  const stop = stopFor(c, groups, confirmed)
  if (stop) return stop
  const outcome = await change()
  if (outcome.success) await log(groups, outcome.data)
  return outcome
}

/** Grades 7.1: the released results of this exam are a part of final grades, so only admin may take them away */
export async function isInFinalGrades(c: Change, exam: LockedExam): Promise<boolean> {
  if (exam.releasedAt === null || !exam.percentage.gt(0)) return false
  return hasOpenRelease(c.tx, await affectedEnrollments(c.tx, { offeringId: exam.offeringId }))
}
