import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// Deleting a class, subject or academic year that was created by mistake (Requirement 22). Changes run only inside
// runChange(). The trigger refuse_delete checks once more that no row of any table points to it

const none = { none: {} } as const
/** Every list of the model must be in here, so a new table that belongs to it does not compile without a decision */
type Nothing<Lists> = Record<keyof Lists, typeof none>

const EMPTY_YEAR: Nothing<Prisma.AcademicYearCountOutputTypeSelect> = {
  classes: none, offerings: none, bookEditions: none, semesterRecitations: none,
}
const EMPTY_SUBJECT: Nothing<Prisma.SubjectCountOutputTypeSelect> = {
  offerings: none, questions: none, questionImports: none, importPreviews: none, bookEditions: none, bookUploads: none,
  practiceExams: none,
}
/** Removed subjects, and students who left or were added by mistake, are rows too */
const EMPTY_CLASS: Nothing<Prisma.ClassCountOutputTypeSelect> = {
  previousClasses: none, subjects: none, memberships: none, semesterRecitations: none,
}

export const isEmptyYear = async (tx: Tx, id: string) => (await tx.academicYear.count({ where: { id, ...EMPTY_YEAR } })) === 1
export const isEmptySubject = async (tx: Tx, id: string) => (await tx.subject.count({ where: { id, ...EMPTY_SUBJECT } })) === 1
export const isEmptyClass = async (tx: Tx, id: string) => (await tx.class.count({ where: { id, ...EMPTY_CLASS } })) === 1

export async function findEmptySubjects(tx: Tx): Promise<Set<string>> {
  return new Set((await tx.subject.findMany({ where: EMPTY_SUBJECT, select: { id: true } })).map(({ id }) => id))
}

// FOR UPDATE: a new row that points to this one waits, and one that was added before is saved now and can be seen

export async function lockYearToDelete(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM academic_years WHERE id = ${id}::uuid FOR UPDATE`
}
export async function lockSubjectToDelete(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM subjects WHERE id = ${id}::uuid FOR UPDATE`
}
export async function lockClassToDelete(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM classes WHERE id = ${id}::uuid FOR UPDATE`
}

export async function deleteYear(tx: Tx, id: string): Promise<void> {
  await tx.academicYear.delete({ where: { id }, select: { id: true } })
}
export async function deleteSubject(tx: Tx, id: string): Promise<void> {
  await tx.subject.delete({ where: { id }, select: { id: true } })
}
export async function deleteClass(tx: Tx, id: string): Promise<void> {
  await tx.class.delete({ where: { id }, select: { id: true } })
}
