import { readClock, type Change } from '@/lib/academics/change'
import { lockSubjectRows, shareSubjectRows } from '@/lib/db/queries/grade-changes'

/**
 * The lock of all grades: the rows of the subjects. Changes of exams take the same one (question-bank/locks.ts), so nothing
 * that a grade is made of can change afterwards. Nobody who holds it may ask for the lock `academic-structure`
 */
export async function lockSubjects(c: Change, where: { offeringIds: string[] } | { academicYearId: string }): Promise<void> {
  await lockSubjectRows(c.tx, where)
  readClock(c) // A release that waited uses the present state of the exams
}

/** For an automatic result of one student. The only place that takes these rows while it holds `academic-structure` */
export async function lockSubjectsOf(c: Change, studentId: string): Promise<void> {
  await shareSubjectRows(c.tx, studentId)
  readClock(c)
}
