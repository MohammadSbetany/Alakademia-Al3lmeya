import type { AttendanceStatus } from '@/generated/prisma/enums'
import { hebronNow } from '@/lib/academics/calendar'
import { fail, runChange, type ChangeContext, type Outcome } from '@/lib/academics/change'
import { audit } from '@/lib/academics/main-membership'
import { groupWarnings, unconfirmed, type WarningGroup } from '@/lib/academics/warnings'
import {
  loadRecordable, lockForRecording, saveValues, type Recordable, type ValueToSave,
} from '@/lib/db/queries/attendance'
import { planBulk, type Choice, type Conflict } from '@/lib/bulk-save'
import { recordingRefused, sameSlot, type Slot } from './time'

/** Null: not recorded */
export type Status = AttendanceStatus | null
export type SaveResult =
  | { saved: false; conflicts: Conflict<Status>[] }
  | { saved: true; notInList: number; values: Record<string, Status> }

/**
 * Saves the choices of one page together. `arrivedAt` is taken before anything else, so waiting does not count (6.5).
 * It does not take the lock of academic-structure: only the lecture is locked.
 */
export function saveAttendance(
  ctx: ChangeContext, arrivedAt: Date,
  input: { lecture: Slot & { id: string }; choices: Choice<Status>[]; confirmed: string[] }
): Promise<Outcome<SaveResult>> {
  if (ctx.actor === 'automatic' || ctx.actor.role === 'STUDENT') return Promise.resolve(fail('auth.actionForbidden'))
  const { id: actorId, role } = ctx.actor
  return runChange<SaveResult>(ctx, async (c) => {
    const lecture = await lockForRecording(c.tx, input.lecture.id, role === 'TEACHER' ? actorId : null)
    // The permission comes before every other answer (11.3, 11.5, 11.9)
    if (!lecture) return fail(role === 'ADMIN' ? 'academics.staleData' : 'auth.actionForbidden')
    if (lecture.status !== 'SCHEDULED' || !sameSlot(lecture, input.lecture)) return fail('academics.staleData') // 7.16
    const refused = recordingRefused(lecture, role, hebronNow(arrivedAt))
    if (refused) return fail(refused)

    const rows = await loadRecordable(c.tx, lecture.id, role === 'ADMIN')
    const byStudent = new Map(rows.map((r) => [r.studentId, r]))
    const plan = planBulk(new Map(rows.map((r) => [r.studentId, r.status])), input.choices)
    if (plan.conflicts.length > 0) return { success: true, data: { saved: false, conflicts: plan.conflicts } } // 7.14
    const save = plan.save.map(({ id, value }) => ({ row: byStudent.get(id)!, status: value }))

    const groups: WarningGroup[] = save.filter(({ row }) => !row.shown)
      .flatMap(({ row }) => groupWarnings({ id: row.studentId, name: row.name }, [{ code: 'W26', params: {} }]))
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    if (save.length > 0) {
      const toSave: ValueToSave[] = save.map(({ row, status }) => ({ ...row, status }))
      await saveValues(c.tx, lecture.id, toSave, actorId, c.now)
      const { day, start, end } = lecture
      await audit(c, save.map(({ row, status }) => ({
        action: status === null ? 'attendance_cleared' : row.status === null ? 'attendance_recorded' : 'attendance_changed',
        details: {
          lectureId: lecture.id, offeringId: lecture.offeringId, day, start, end, studentId: row.studentId,
          classId: row.classId, old: row.status, new: status,
          warnings: groups.find((g) => g.student!.id === row.studentId)?.warnings ?? [],
        },
      })))
    }
    const saved = new Map(save.map(({ row, status }) => [row.studentId, status]))
    // Only students of the page: a teacher must not learn more than the page shows (11.10)
    const values = Object.fromEntries(rows.filter((r) => input.choices.some((x) => x.id === r.studentId) || r.shown)
      .map((r) => [r.studentId, saved.has(r.studentId) ? saved.get(r.studentId)! : r.status]))
    return { success: true, data: { saved: true, notInList: plan.unknown.length, values } }
  }, null)
}
