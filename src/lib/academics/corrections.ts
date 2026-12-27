import { randomUUID } from 'node:crypto'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadByMembership } from '@/lib/db/queries/academic-state'
import type { Day } from './calendar'
import { DONE, fail, recordChange, runChange, type Confirmed, type Op } from './change'
import { hasAcademicRecords } from './later-specs'
import { notBeforeStart } from './main-membership'
import { endingWith, isOpen } from './rules'
import { groupWarnings, unconfirmed, warningsFor } from './warnings'

// Leaving, removal, "added by mistake" and undo of a membership (Requirements 11 and 12).

export type Ending = { kind: 'LEFT' | 'REMOVED'; reason: string; endedOn: Day }

/** 11.1 to 11.7. Subjects with other classes stay */
export const endMembership: Op<{ membershipId: string } & Ending> = (ctx, { membershipId, kind, endedOn, ...input }) =>
  runChange(ctx, async (c) => {
    const reason = input.reason.trim()
    if (!reason) return fail('academics.reasonRequired', 'reason')
    const found = await loadByMembership(c.tx, membershipId)
    if (!found || !isOpen(found.membership)) return fail('academics.staleData')
    const { student, membership } = found
    if (endedOn > c.today || endedOn < membership.startedOn) return fail('academics.endDateInvalid', 'endedOn')

    const actionId = randomUUID()
    // Judged on the chosen day, not on the day when admin records it (11.6)
    const ends = endingWith(student, membershipId, endedOn)
    await rows.insertActions(c.tx, [{ id: actionId, studentId: student.id, reason }], c)
    await rows.endMemberships(c.tx, kind, [{ id: membershipId, endedOn, actionId }])
    await rows.endEnrollments(
      c.tx, kind, ends.map((e) => ({ id: e.id, endedOn: notBeforeStart(e, endedOn), actionId }))
    )
    await recordChange(c, [
      {
        action: kind === 'LEFT' ? 'class_student_left' : 'class_student_removed',
        details: {
          actionId, studentId: student.id, classId: membership.class.id, membershipId, reason, date: endedOn,
          ended: ends.map((e) => e.offering.id),
        },
      },
    ])
    return DONE
  })

/** 12.7 to 12.9, for every membership without the mark. Completed subjects end too, so they count nowhere (12.12) */
export const markAddedByMistake: Op<{ membershipId: string } & Confirmed> = (ctx, { membershipId, confirmed }) =>
  runChange(ctx, async (c) => {
    const found = await loadByMembership(c.tx, membershipId)
    if (!found || found.membership.mistakeActionId) return fail('academics.staleData')
    const { student, membership } = found
    const hasRecords = await hasAcademicRecords(c.tx, student.id, membershipId)
    const groups = groupWarnings(student, hasRecords ? [{ code: 'W16', params: {} }] : [])
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    const actionId = randomUUID()
    const ends = student.enrollments.filter((e) => e.membershipId === membershipId && !e.endedOn)
    await rows.insertActions(c.tx, [{ id: actionId, studentId: student.id }], c)
    await rows.saveMistake(c.tx, membershipId, actionId)
    await rows.endEnrollments(c.tx, 'MISTAKE', ends.map((e) => ({ id: e.id, endedOn: c.today, actionId })))
    await recordChange(c, [
      {
        action: 'class_student_added_by_mistake',
        details: {
          actionId, studentId: student.id, classId: membership.class.id, membershipId, date: c.today,
          warnings: warningsFor(groups, student.id),
        },
      },
    ])
    return DONE
  })
