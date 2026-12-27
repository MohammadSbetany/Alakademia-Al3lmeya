import { randomUUID } from 'node:crypto'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadByMembership } from '@/lib/db/queries/academic-state'
import type { MessageKey } from '@/lib/i18n'
import type { Day } from './calendar'
import { DONE, fail, recordChange, runChange, type Confirmed, type Op } from './change'
import { hasAcademicRecords } from './later-specs'
import { notBeforeStart } from './main-membership'
import {
  countingOfferings, endingWith, hasOffering, isOpen, needsYear3Recitation, subjectWarnings, yearWithClass,
} from './rules'
import type { ClassState, EnrollmentState, MembershipState, StudentState } from './state'
import { groupWarnings, unconfirmed, warningsFor, type Warning } from './warnings'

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

// ---- Undo ----

export type UndoPlan = {
  /** Open afterwards. Otherwise it is as it was before the mark: left, or with its result */
  opens: boolean
  reopens: EnrollmentState[]
  /** Those that the undone action moved to another class */
  movesBack: EnrollmentState[]
  /** Not in the class any more, so they stay as they are (12.5) */
  gone: EnrollmentState[]
  /** The other open main membership. It ends as a transfer today */
  closes?: MembershipState
  closeMoves: EnrollmentState[]
  closeEnds: EnrollmentState[]
  warnings: Warning[]
}

/**
 * 12.5: the subject is not in the class, and was removed from it in the action that is undone, or after admin
 * recorded that action. A completed subject that was removed before can still come back.
 */
export const removedSince = (c: ClassState, { offering }: EnrollmentState, recorded: Date | null): boolean =>
  !hasOffering(c, offering.id) &&
  c.links.some(({ offering: { id }, removedAt }) => id === offering.id && removedAt && recorded && removedAt >= recorded)

/** 12.5 as an error, when nothing at all can be opened again */
export const subjectGone = (gone: EnrollmentState[]) => ({
  error: 'academics.note.subjectGone' as const,
  params: { subject: new Intl.ListFormat('ar').format(gone.map((e) => e.offering.subject)) },
})

/** The mark lies on top, so it is undone first */
const lastAction = (m: MembershipState) => m.mistakeActionId ?? m.endActionId

/**
 * What the undo of the last action on this membership does. `movedAway` has the enrollments that this action
 * moved to another class, with the moment of the change. The pages show the plan before the dialog, and the operation calculates it again.
 */
export function planUndo(
  s: StudentState,
  m: MembershipState,
  movedAway: Map<string, Date>,
  today: Day
): UndoPlan | { error: MessageKey; params?: Record<string, string> } {
  const actionId = lastAction(m)
  if (!actionId) return { error: 'academics.staleData' }
  const opens = !m.result && !(m.mistakeActionId && m.endedOn)

  // 1. What comes back
  const inClass = (e: EnrollmentState) => hasOffering(m.class, e.offering.id)
  const ended = s.enrollments.filter((e) => e.membershipId === m.id && e.endActionId === actionId)
  const moved = s.enrollments.filter((e) => {
    if (!movedAway.has(e.id) || e.membershipId === m.id) return false
    const { mistakeActionId } = s.memberships.find((other) => other.id === e.membershipId)!
    // It still counts, or it ended only because the other class was marked "added by mistake"
    return !e.endedOn || (mistakeActionId !== null && e.endActionId === mistakeActionId)
  })
  const isGone = (e: EnrollmentState) => removedSince(m.class, e, movedAway.get(e.id) ?? e.endedAt)
  const reopens = ended.filter((e) => !isGone(e))
  const movesBack = moved.filter((e) => !isGone(e))
  const gone = [...ended, ...moved].filter(isGone)
  const back = [...reopens, ...movesBack]
  const isEmpty = back.length === 0 && !s.enrollments.some((e) => e.membershipId === m.id && !e.endedOn)
  if (opens && m.kind === 'SUBJECT_ONLY' && isEmpty) return subjectGone(gone)

  // 2. A student is in one main class, and once in the same class
  const open = s.memberships.filter((other) => opens && other.id !== m.id && other.kind === m.kind && isOpen(other))
  if (open.some((other) => other.class.id === m.class.id)) return { error: 'academics.alreadyInClass' }
  const closes = m.kind === 'MAIN' ? open[0] : undefined
  const inOther = s.enrollments.filter(
    (e) => closes && e.membershipId === closes.id && !e.endedOn && !movesBack.includes(e)
  )
  // What the undone transfer itself started goes away with it, also when its semester has ended
  const started = inOther.filter((e) => e.startActionId === actionId)
  const active = closes ? endingWith(s, closes.id, today).filter((e) => inOther.includes(e) && !started.includes(e)) : []
  const isBack = (e: EnrollmentState) => back.some((other) => other.offering.id === e.offering.id)
  const closeMoves = active.filter((e) => inClass(e) && !isBack(e)) // 13.3
  const closeEnds = [...started, ...active.filter((e) => !closeMoves.includes(e))]

  // 3. The rules, from the enrollments before and after
  const stays = s.enrollments.filter((e) => !e.endedOn && !closeEnds.includes(e) && !movesBack.includes(e))
  const after = [...stays, ...back].map((e) => e.offering)
  if (new Set(after.map((o) => o.id)).size < after.length) return { error: 'academics.alreadyInOffering' } // 12.4
  const added = back.filter((e) => e.endedOn).map((e) => e.offering)
  const warnings = subjectWarnings(countingOfferings(s), after, added)
  if (!s.active) warnings.push({ code: 'W9', params: {} })
  if (closes) warnings.push({ code: 'W10', params: { class: closes.class.name } })
  if (opens && m.kind === 'MAIN' && needsYear3Recitation(s, m.class.studyYear, m.id)) {
    warnings.push({ code: 'W11', params: {} })
  }
  return { opens, reopens, movesBack, gone, closes, closeMoves, closeEnds, warnings }
}

const offeringIds = (enrollments: EnrollmentState[]) => enrollments.map((e) => e.offering.id)

/**
 * 12.1 to 12.7. `gone` has the names of the subjects that did not come back. `undoneActionId` is the action that
 * the page showed. A mark can lie on a leaving, so without it a second click would undo the leaving too (20.9).
 * The Server Action always sends it.
 */
export const undoMembership: Op<
  { membershipId: string; undoneActionId?: string } & Confirmed,
  { gone: string[] }
> = (ctx, { membershipId, confirmed, ...shown }) =>
  runChange(ctx, async (c) => {
    const found = await loadByMembership(c.tx, membershipId)
    const undoneActionId = found && lastAction(found.membership)
    if (!undoneActionId || (shown.undoneActionId ?? undoneActionId) !== undoneActionId) {
      return fail('academics.staleData')
    }
    const { student, membership: m } = found
    const movedAway = await rows.findMovedAway(c.tx, undoneActionId, membershipId)
    const plan = planUndo(student, m, movedAway, c.today)
    if ('error' in plan) return { success: false, ...plan }
    const { opens, reopens, movesBack, gone, closes, closeMoves, closeEnds } = plan
    const groups = groupWarnings(student, plan.warnings)
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    const actionId = randomUUID()
    const end = (id: string) => ({ id, endedOn: c.today, actionId })
    await rows.insertActions(c.tx, [{ id: actionId, studentId: student.id }], c)
    // The other class first, because of the unique indexes
    if (closes) await rows.endMemberships(c.tx, 'TRANSFERRED', [end(closes.id)])
    await rows.endEnrollments(c.tx, 'TRANSFERRED', closeEnds.map((e) => end(e.id)))
    await rows.reopenMembership(c.tx, membershipId, {
      undo: m.mistakeActionId ? 'MISTAKE' : 'END',
      openedAt: opens ? c.now : undefined,
    })
    await rows.reopenEnrollments(c.tx, [...reopens, ...movesBack].map((e) => e.id))
    await rows.moveEnrollments(
      c.tx,
      [...movesBack, ...closeMoves].map((e) => ({
        enrollmentId: e.id, fromMembershipId: e.membershipId, toMembershipId: membershipId,
        countedStudyYear: yearWithClass(e, m.class), movedOn: c.today, actionId,
      })),
      c.now
    )
    const common = { actionId, studentId: student.id, classId: m.class.id, membershipId, date: c.today }
    await recordChange(c, [
      {
        action: 'class_student_restored',
        details: {
          ...common, undoneActionId,
          old: { endedOn: m.endedOn, endKind: m.endKind, mistake: m.mistakeActionId !== null },
          restored: offeringIds(reopens), movedBack: offeringIds(movesBack), notRestored: offeringIds(gone),
          warnings: warningsFor(groups, student.id),
        },
      },
      ...(closes
        ? [
            {
              action: 'class_student_transferred' as const,
              details: {
                ...common, enrolled: [], fromClassId: closes.class.id, moved: offeringIds(closeMoves),
                ended: offeringIds(closeEnds),
              },
            },
          ]
        : []),
    ])
    return { success: true, data: { gone: [...new Set(gone.map((e) => e.offering.subject))] } }
  })
