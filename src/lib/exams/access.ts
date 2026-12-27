import type { Prisma } from '@/generated/prisma/client'
import { taughtOffering } from '@/lib/academics/access'
import { fail, readClock, recordChange, type Change, type Outcome } from '@/lib/academics/change'
import { groupWarnings, unconfirmed, withoutNames, type Warning, type WarningGroup } from '@/lib/academics/warnings'
import type { AuditAction } from '@/lib/audit'
import { startedStudents, type StartedStudent } from '@/lib/db/queries/exam-attempts'
import { findExamPlace, loadExam, lockExamRow, shareExamRow } from '@/lib/db/queries/exam-changes'
import { writeDownRelease } from '@/lib/db/queries/exam-release'
import { lockBank } from '@/lib/question-bank/locks'

// The lock order is in question-bank/locks.ts. Every change of an exam goes through these functions

/** Also writes down the release (exam-release.ts), so no change can forget it */
export async function lockExam(c: Change, examId: string) {
  await lockExamRow(c.tx, examId)
  readClock(c)
  await writeDownRelease(c.tx, examId, c.now)
  return loadExam(c.tx, examId)
}
export type LockedExam = Awaited<ReturnType<typeof lockExam>>

/** For the start of an exam (spec 7): starts wait only for changes of this exam, never for each other */
export async function shareExam(c: Change, examId: string): Promise<void> {
  await shareExamRow(c.tx, examId)
  readClock(c)
}

export type OpenExam = {
  exam: LockedExam
  subjectId: string
  attempts: StartedStudent[]
  /** 10.1 and 10.3: known only after the lock */
  started: boolean
  released: boolean
}

type Options = { adminOnly?: boolean; /** The exam must be cancelled */ cancelled?: boolean }

/** The beginning of every change of an exam by admin or a teacher: rights, locks, state */
export async function openExam(
  c: Change,
  examId: string,
  { adminOnly = false, cancelled = false }: Options = {}
): Promise<{ stop: Outcome<never> } | { stop: null; x: OpenExam }> {
  const place = await findExamPlace(c.tx, examId)
  const isAllowed = async () => c.role === 'ADMIN'
    || (c.role === 'TEACHER' && !adminOnly && place !== null && (await taughtOffering(c.tx, c.actorId!, place.offeringId)) !== null)
  // Also for a wrong ID, so a teacher learns nothing about other exams (14.2)
  if (!(await isAllowed())) return { stop: fail('auth.actionForbidden') }
  if (!place) return { stop: fail('academics.staleData') }
  const { subjectId } = place
  await lockBank(c, subjectId)
  const exam = await lockExam(c, examId)
  if (!(await isAllowed())) return { stop: fail('auth.actionForbidden') } // The assignment ended during the wait
  if ((exam.cancelledAt !== null) !== cancelled) return { stop: fail('academics.staleData') } // 10.9
  const attempts = await startedStudents(c.tx, examId)
  return {
    stop: null,
    x: { exam, subjectId, attempts, started: attempts.length > 0, released: exam.releasedAt !== null },
  }
}

/** Null: go on. Admin confirms the warnings. A teacher never can, whatever the request contains (1.3) */
export function stopFor(c: Change, groups: WarningGroup[], confirmed: string[]): Outcome<never> | null {
  if (c.role !== 'ADMIN') return groups.length > 0 ? { success: false, warnings: groups, adminOnly: true } : null
  const open = unconfirmed(groups, confirmed, false)
  return open && { success: false, warnings: open }
}

/** 10.1: W28 after the first start, W35 after the release */
export function contentWarnings({ started, released }: OpenExam): WarningGroup[] {
  const warnings: Warning[] = []
  if (started) warnings.push({ code: 'W28', params: {} })
  if (released) warnings.push({ code: 'W35', params: {} })
  return groupWarnings(null, warnings)
}

/** One audit entry (15.2). `details` never gets a text of a question, an answer, a reason or a note (12.7) */
export function logExam(
  c: Change,
  action: AuditAction,
  exam: { id: string; offeringId: string },
  details: Prisma.InputJsonObject = {},
  groups: WarningGroup[] = []
): Promise<void> {
  const warnings = groups.flatMap((group) => group.warnings).map(withoutNames)
  return recordChange(c, [{
    action,
    details: { examId: exam.id, offeringId: exam.offeringId, ...details, ...(warnings.length > 0 && { warnings }) },
  }])
}
