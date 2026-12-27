import { readClock, type Change } from '@/lib/academics/change'
import { teachesSubject } from '@/lib/db/queries/academic-state'
import { lockSubject } from '@/lib/db/queries/exam-changes'

// Lock order: the acting user, the subject (its bank), the exam, everything else.
// The one order of all locks is in §6.1 of the design of academic-structure

/** Waits for other changes of this bank and of its exams. False: there is no such subject */
export async function lockBank(c: Change, subjectId: string): Promise<boolean> {
  const found = await lockSubject(c.tx, subjectId)
  readClock(c)
  return found
}

/** 2.3: admin, or a teacher with an open assignment in the subject */
export async function mayUseBank(c: Change, subjectId: string): Promise<boolean> {
  if (c.role === 'ADMIN') return true
  return c.role === 'TEACHER' && teachesSubject(c.tx, c.actorId!, subjectId)
}
