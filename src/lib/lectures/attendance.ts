import type { AttendanceStatus } from '@/generated/prisma/enums'
import { hebronNow } from '@/lib/academics/calendar'
import { fail, readClock, recordChange, runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { groupWarnings, unconfirmed } from '@/lib/academics/warnings'
import type { AuditAction } from '@/lib/audit'
import { planBulk, type Choice, type Conflict } from '@/lib/bulk-save'
import { loadRecordable, lockForRecording, saveValues } from '@/lib/db/queries/attendance'
import { slotOf } from './checks'
import { recordingRefused, sameSlot, type Slot } from './time'

/** Null: not recorded */
export type Status = AttendanceStatus | null
export type SaveResult =
  | { saved: false; conflicts: Conflict<Status>[] }
  /** `values`: what is saved now for the students of the page. `notInList`: refused students, without names (7.15) */
  | { saved: true; notInList: number; values: Record<string, Status> }

const actionOf = (old: Status, status: Status): AuditAction => {
  if (status === null) return 'attendance_cleared'
  return old === null ? 'attendance_recorded' : 'attendance_changed'
}

/**
 * Saves the choices of one page together. `arrivedAt` is taken before anything else, so waiting does not count (6.5).
 * It does not take the lock of academic-structure: only the lecture is locked.
 */
export function saveAttendance(
  ctx: ChangeContext,
  arrivedAt: Date,
  input: { lecture: Slot & { id: string }; choices: Choice<Status>[]; confirmed: string[] }
): Promise<Outcome<SaveResult>> {
  if (ctx.actor === 'automatic' || ctx.actor.role === 'STUDENT') return Promise.resolve(fail('auth.actionForbidden'))
  const { id: actorId, role } = ctx.actor
  return runChange<SaveResult>(ctx, async (c) => {
    const lecture = await lockForRecording(c.tx, input.lecture.id, role === 'TEACHER' ? actorId : null)
    readClock(c) // The history is sorted by this time, and the last value counts
    // The permission comes before every other answer (11.3, 11.5, 11.9)
    if (!lecture) return fail(role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden')
    if (lecture.status !== 'SCHEDULED' || !sameSlot(lecture, input.lecture)) return fail('academics.staleData') // 7.16
    const refused = recordingRefused(lecture, role, hebronNow(arrivedAt))
    if (refused) return fail(refused)

    const rows = await loadRecordable(c.tx, lecture.id, role === 'ADMIN')
    const byStudent = new Map(rows.map((row) => [row.studentId, row]))
    const plan = planBulk(new Map(rows.map((row) => [row.studentId, row.status])), input.choices)
    if (plan.conflicts.length > 0) return { success: true, data: { saved: false, conflicts: plan.conflicts } } // 7.14

    const changes = plan.save.map(({ id, old, value }) => {
      const row = byStudent.get(id)!
      const student = { id, name: row.name }
      return { row, old, status: value, groups: row.shown ? [] : groupWarnings(student, [{ code: 'W26', params: {} }]) }
    })
    const stop = unconfirmed(changes.flatMap(({ groups }) => groups), input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    if (changes.length > 0) {
      await saveValues(c.tx, lecture.id, changes.map(({ row, status }) => ({ ...row, status })), actorId, c.now)
      await recordChange(c, changes.map(({ row, old, status, groups }) => ({
        action: actionOf(old, status),
        details: {
          lectureId: lecture.id, offeringId: lecture.offeringId, ...slotOf(lecture),
          studentId: row.studentId, classId: row.classId, old, new: status,
          warnings: groups.flatMap(({ warnings }) => warnings),
        },
      })))
    }

    // Only students of the page: the others of 5.10 are not in the answer unless they were sent (11.10)
    const sent = new Set(input.choices.map(({ id }) => id))
    const values = new Map(rows.filter((row) => row.shown || sent.has(row.studentId)).map((row) => [row.studentId, row.status]))
    for (const { row, status } of changes) values.set(row.studentId, status)
    return { success: true, data: { saved: true, notInList: plan.unknown.length, values: Object.fromEntries(values) } }
  }, null)
}
