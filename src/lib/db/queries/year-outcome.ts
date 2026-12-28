import type { Prisma } from '@/generated/prisma/client'
import { compareArabic } from '@/lib/arabic'
import { waitingReasons, type WaitingReason } from '@/lib/academics/access'
import { toClass, type ClassSummary } from '@/lib/academics/views'
import { CLASS, findWaitingAmong } from './academic-lists'
import { loadClasses, loadStudents } from './academic-state'
import { waitingForResult } from './grade-lists'

type Tx = Prisma.TransactionClient

/** Only numbers, no names. They follow from what the automatic change saved, and nothing here decides anything */
export type YearOutcome = {
  /** Moved up to these classes */
  moved: { class: ClassSummary; count: number }[]
  /** Passed study year 4 */
  finished: number
  /** On the list of AS 15.1. A student can have several reasons */
  waiting: { count: number; reasons: { reason: WaitingReason; count: number }[] }
  /** On the same list, with the result STAYED, which only admin records */
  staying: number
  /** On the list of 10.6 */
  undecided: { failed: number; automaticFailed: number }
  /** The waiting list shows deactivated students only when admin asks */
  withInactive: boolean
}

/**
 * 10.13: what became of the school year of the students of a release that began at `since`. The caller has checked that the user is an
 * admin. Null: no year has ended for them, as after most releases
 */
export async function yearOutcome(tx: Tx, enrollmentIds: string[], since: Date, now: Date): Promise<YearOutcome | null> {
  const released = await tx.enrollment.findMany({ where: { id: { in: enrollmentIds } }, select: { studentId: true }, distinct: ['studentId'] })
  const ids = released.map(({ studentId }) => studentId)
  const main = { studentId: { in: ids }, kind: 'MAIN', mistakeActionId: null } satisfies Prisma.ClassMembershipWhereInput

  const placed = await tx.classMembership.findMany({
    where: { ...main, openedAt: { gte: since }, endedOn: null, startAction: { recordedById: null } }, select: { class: { select: CLASS } },
  })
  const moved = [...Map.groupBy(placed, (row) => row.class.id).values()]
    .map((rows) => ({ class: toClass(rows[0].class), count: rows.length }))
    .sort((a, b) => a.class.studyYear - b.class.studyYear || compareArabic(a.class.name, b.class.name))
  const finished = await tx.classMembership.count({ where: { ...main, result: 'PASSED', resultAt: { gte: since }, class: { studyYear: 4 } } })

  const rows = await findWaitingAmong(tx, ids)
  const states = await loadStudents(tx, rows.map((row) => row.studentId))
  const nextClasses = await loadClasses(tx, [...new Set(rows.flatMap((row) => row.nextClassId ?? []))])
  const passed = rows.filter((row) => row.result === 'PASSED')
  const reasons = passed.flatMap((row) => waitingReasons(states.get(row.studentId)!, (row.nextClassId && nextClasses.get(row.nextClassId)) || null))

  const undecided = await waitingForResult(tx, now, ids)
  const automaticFailed = undecided.filter((row) => row.failed.length === 0).length
  if (moved.length + finished + rows.length + undecided.length === 0) return null
  return {
    moved, finished,
    waiting: { count: passed.length, reasons: [...Map.groupBy(reasons, (reason) => reason)].map(([reason, all]) => ({ reason, count: all.length })) },
    staying: rows.length - passed.length,
    undecided: { failed: undecided.length - automaticFailed, automaticFailed },
    withInactive: [...states.values()].some((s) => !s.active),
  }
}

/**
 * The same for the last release that was not ended, so that admin finds it again. All its students have one moment of
 * release. The caller has checked that the user is an admin. Null: nothing is released
 */
export async function lastYearOutcome(tx: Tx, now: Date): Promise<{ releasedAt: Date; year: YearOutcome | null } | null> {
  const last = await tx.gradeRelease.findFirst({ where: { endedAt: null }, orderBy: { releasedAt: 'desc' }, select: { releasedAt: true } })
  if (!last) return null
  const { releasedAt } = last
  const rows = await tx.gradeRelease.findMany({ where: { releasedAt, endedAt: null }, select: { enrollmentId: true } })
  return { releasedAt, year: await yearOutcome(tx, rows.map((row) => row.enrollmentId), releasedAt, now) }
}
