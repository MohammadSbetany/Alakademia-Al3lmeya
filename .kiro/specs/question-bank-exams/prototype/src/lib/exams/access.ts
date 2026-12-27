import { hebronDay } from '@/lib/academics/calendar'
import { taughtOffering } from '@/lib/academics/access'
import { fail, type Change, type Outcome } from '@/lib/academics/change'
import { groupWarnings, unconfirmed, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import { writeDownRelease } from '@/lib/db/queries/exam-release'
import { startedStudents, type StartedStudent } from './started'

// Lock order: subject (its bank), exam, everything else. All changes of staff go through these functions

/** Waits for other changes of this bank and its exams, and reads the clock again after the wait */
export async function lockBank(c: Change, subjectId: string): Promise<boolean> {
  const rows = await c.tx.$queryRaw<unknown[]>`SELECT 1 FROM subjects WHERE id = ${subjectId}::uuid FOR NO KEY UPDATE`
  readClock(c)
  return rows.length === 1
}

/** Also writes down the release (exam-release.ts), so no change can forget it */
export async function lockExam(c: Change, examId: string) {
  await c.tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${examId}::uuid FOR NO KEY UPDATE`
  readClock(c)
  await writeDownRelease(c.tx, examId, c.now)
  return c.tx.exam.findUniqueOrThrow({ where: { id: examId }, include: { offering: { include: { academicYear: true } } } })
}
export type LockedExam = Awaited<ReturnType<typeof lockExam>>

/** For the start of an exam (spec 7): starts do not wait for each other, only for changes, and changes for them */
export async function shareExam(c: Change, examId: string): Promise<void> {
  await c.tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${examId}::uuid FOR SHARE`
  readClock(c)
}

function readClock(c: Change) {
  c.now = c.clock()
  c.today = hebronDay(c.now)
}

/** 2.3: admin, or a teacher with an open assignment in the subject */
export async function mayUseBank(c: Change, subjectId: string): Promise<boolean> {
  if (c.role === 'ADMIN') return true
  if (c.role !== 'TEACHER') return false
  return (await c.tx.teacherAssignment.findFirst({
    where: { teacherId: c.actorId!, endedOn: null, offering: { subjectId } }, select: { id: true },
  })) !== null
}

export type OpenExam = {
  exam: LockedExam; subjectId: string
  /** 10.1 and 10.3: known only after the lock */
  attempts: StartedStudent[]; started: boolean; released: boolean
}

/** The common beginning of every change of an exam: rights, locks, state. A teacher learns nothing about other exams (14.2) */
export async function openExam(
  c: Change, examId: string, options: { adminOnly?: boolean; cancelled?: boolean } = {}
): Promise<{ stop: Outcome<never> } | { stop: null; x: OpenExam }> {
  const found = await c.tx.exam.findUnique({ where: { id: examId }, select: { offeringId: true, offering: { select: { subjectId: true } } } })
  if (c.role !== 'ADMIN') {
    const allowed = found && !options.adminOnly && c.role === 'TEACHER' && await taughtOffering(c.tx, c.actorId!, found.offeringId)
    if (!allowed) return { stop: fail('auth.actionForbidden') }
  }
  if (!found || !(await lockBank(c, found.offering.subjectId))) return { stop: fail('academics.staleData') }
  const exam = await lockExam(c, examId)
  if ((exam.cancelledAt !== null) !== (options.cancelled ?? false)) return { stop: fail('academics.staleData') } // 10.9
  const attempts = await startedStudents(c.tx, examId)
  return { stop: null, x: { exam, subjectId: found.offering.subjectId, attempts, started: attempts.length > 0, released: exam.releasedAt !== null } }
}

/** Null: go on. A teacher sees the warnings but can never confirm them (1.3, AS 1.12) */
export function stopFor(c: Change, groups: WarningGroup[], confirmed: string[]): Outcome<never> | null {
  if (c.role !== 'ADMIN') return groups.length > 0 ? { success: false, warnings: groups, adminOnly: true } : null
  const open = unconfirmed(groups, confirmed, false)
  return open && { success: false, warnings: open }
}

/** 10.1: W28 after the first start, W35 after the release */
export const contentWarnings = (x: OpenExam): WarningGroup[] => groupWarnings(null, [
  ...(x.started ? [{ code: 'W28', params: {} } satisfies Warning] : []),
  ...(x.released ? [{ code: 'W35', params: {} } satisfies Warning] : []),
])
