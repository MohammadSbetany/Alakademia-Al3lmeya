import type { Prisma } from '@/generated/prisma/client'
import { findTaughtSubjects } from '@/lib/db/queries/academic-state'

// What a person may use, for later specs. Callers take the teacher or student from the session (20.8).

/**
 * Every subject that the teacher was ever assigned to, with the academic year of the offering, each pair once.
 * Also from ended assignments: a teacher keeps the books of these subjects. No other access follows from it.
 */
export const taughtSubjects = (
  tx: Prisma.TransactionClient,
  teacherId: string
): Promise<{ subjectId: string; academicYearId: string }[]> => findTaughtSubjects(tx, teacherId)
