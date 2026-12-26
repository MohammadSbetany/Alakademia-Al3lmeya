import { randomUUID } from 'node:crypto'
import { fail, runChange, type Change, type ChangeContext, type Outcome } from './change'
import { audit, endRows, moveEnrollment } from './main-membership'
import type { MessageKey } from '@/lib/i18n'
import { endingWith, isOpen, needsYear3Recitation, openMain, subjectWarnings } from './rules'
import { loadStudents, type EnrollmentState, type MembershipState, type StudentState } from './state'
import { groupWarnings, unconfirmed, type Warning } from './warnings'

async function loadByMembership(c: Change, membershipId: string) {
  const row = await c.tx.classMembership.findUnique({ where: { id: membershipId } })
  const student = row && (await loadStudents(c.tx, [row.studentId])).get(row.studentId)
  const membership = student?.memberships.find((m) => m.id === membershipId)
  return student && membership ? { student, membership } : null
}

async function newAction(c: Change, studentId: string, reason?: string): Promise<string> {
  const id = randomUUID()
  await c.tx.studentAction.create({
    data: { id, studentId, reason, recordedById: c.actorId, createdAt: c.now },
  })
  return id
}

/** 11.1 to 11.8 */
export function endMembership(
  ctx: ChangeContext, input: { membershipId: string; kind: 'LEFT' | 'REMOVED'; reason: string; endedOn: string }
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const reason = input.reason.trim()
    if (!reason) return fail('academics.reasonRequired', 'reason')
    const found = await loadByMembership(c, input.membershipId)
    if (!found || !isOpen(found.membership)) return fail('academics.staleData')
    const { student, membership } = found
    if (input.endedOn > c.today || input.endedOn < membership.startedOn) return fail('academics.endDateInvalid', 'endedOn')
    const ends = endingWith(student, membership.id, input.endedOn) // Judged on the chosen day, not today (11.6)
    const actionId = await newAction(c, student.id, reason)
    await endRows(c, actionId, input.kind, input.endedOn, [membership.id], ends)
    await audit(c, [{
      action: input.kind === 'LEFT' ? 'class_student_left' : 'class_student_removed',
      details: {
        actionId, studentId: student.id, classId: membership.class.id, membershipId: membership.id,
        reason, date: input.endedOn, ended: ends.map((e) => e.offering.id),
      },
    }])
    return { success: true, data: null }
  })
}

/** 12.7 to 12.12 */
export function markAddedByMistake(
  ctx: ChangeContext, input: { membershipId: string; confirmed: string[] }
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const found = await loadByMembership(c, input.membershipId)
    if (!found || found.membership.mistakeActionId) return fail('academics.staleData')
    const { student, membership } = found
    // W16 comes from hasAcademicRecords(), which finds nothing until specs 5, 7 and 8
    const actionId = await newAction(c, student.id)
    const ends = student.enrollments.filter((e) => e.membershipId === membership.id && !e.endedOn)
    await c.tx.classMembership.update({ where: { id: membership.id }, data: { mistakeActionId: actionId } })
    await endRows(c, actionId, 'MISTAKE', c.today, [], ends)
    await audit(c, [{
      action: 'class_student_added_by_mistake',
      details: { actionId, studentId: student.id, classId: membership.class.id, membershipId: membership.id, date: c.today },
    }])
    return { success: true, data: null }
  })
}

export type UndoPlan = {
  /** What the membership is after the undo: open, or as it was before the mark "added by mistake" */
  opens: boolean
  reopen: EnrollmentState[]
  moveBack: EnrollmentState[]
  /** Subjects that are no longer in the class (12.5) */
  gone: string[]
  closes?: MembershipState
  closeMoves: EnrollmentState[]
  closeEnds: EnrollmentState[]
  warnings: Warning[]
}

/** Pure. `movedIds` are the enrollments that the undone action moved away from this membership. */
export function planUndo(
  s: StudentState, m: MembershipState, movedIds: Set<string>, today: string
): UndoPlan | { error: MessageKey } {
  const actionId = m.mistakeActionId ?? m.endActionId
  if (!actionId) return { error: 'academics.staleData' }
  const opens = !m.result && (m.mistakeActionId ? !m.endedOn : true)

  const inClass = (e: EnrollmentState) =>
    m.class.links.some((l) => !l.removedAt && l.offering.id === e.offering.id)
  // Removed from the class at the same time as the enrollment ended, or later
  const removedLater = (e: EnrollmentState) => !inClass(e) && m.class.links.some((l) =>
    l.offering.id === e.offering.id && l.removedAt !== null && e.endedAt !== null && l.removedAt >= e.endedAt)

  const ended = s.enrollments.filter((e) => e.membershipId === m.id && e.endActionId === actionId)
  const reopen = ended.filter((e) => !removedLater(e))
  const moved = s.enrollments.filter((e) => {
    if (!movedIds.has(e.id) || e.membershipId === m.id) return false
    const holder = s.memberships.find((x) => x.id === e.membershipId)!
    // Not ended, or ended only because the other class was marked "added by mistake"
    return !e.endedOn || (holder.mistakeActionId !== null && e.endActionId === holder.mistakeActionId)
  })
  const moveBack = moved.filter(inClass)
  const gone = [...ended.filter(removedLater), ...moved.filter((e) => !inClass(e))].map((e) => e.offering.subject)

  const open = opens ? s.memberships.find((x) => x.id !== m.id && x.kind === m.kind && isOpen(x)
    && (m.kind === 'MAIN' || x.class.id === m.class.id)) : undefined
  if (open && open.class.id === m.class.id) return { error: 'academics.alreadyInClass' } // 7.8
  const back = [...reopen, ...moveBack]
  const inOpen = open ? s.enrollments.filter((e) => e.membershipId === open.id && !e.endedOn && !moveBack.includes(e)) : []
  // What the undone transfer itself started goes away with it, also when its semester has ended
  const started = inOpen.filter((e) => e.startActionId === actionId)
  const active = open ? endingWith(s, open.id, today).filter((e) => inOpen.includes(e) && !started.includes(e)) : []
  const backIds = new Set(back.map((e) => e.offering.id))
  const closeMoves = active.filter((e) => inClass(e) && !backIds.has(e.offering.id)) // 13.3
  const closeEnds = [...started, ...active.filter((e) => !closeMoves.includes(e))]

  const before = s.enrollments.filter((e) => !e.endedOn)
  const after = [...before.filter((e) => !closeEnds.includes(e) && !moveBack.includes(e)), ...back].map((e) => e.offering)
  if (new Set(after.map((o) => o.id)).size < after.length) return { error: 'academics.alreadyInOffering' } // 12.4

  const added = back.filter((e) => e.endedOn).map((e) => e.offering)
  const warnings = subjectWarnings(before.map((e) => e.offering), after, added)
  if (!s.active) warnings.push({ code: 'W9', params: {} })
  if (open) warnings.push({ code: 'W10', params: { class: open.class.name } })
  if (opens && m.kind === 'MAIN' && needsYear3Recitation(s, m.class.studyYear, m.id)) {
    warnings.push({ code: 'W11', params: {} })
  }
  return { opens, reopen, moveBack, gone, closes: open, closeMoves, closeEnds, warnings }
}

/** 12.1, 12.3 to 12.6 */
export function undoMembership(
  ctx: ChangeContext, input: { membershipId: string; confirmed: string[] }
): Promise<Outcome<{ gone: string[] }>> {
  return runChange(ctx, async (c) => {
    const found = await loadByMembership(c, input.membershipId)
    if (!found) return fail('academics.staleData')
    const { student, membership: m } = found
    const undone = m.mistakeActionId ?? m.endActionId
    if (!undone) return fail('academics.staleData')
    const moves = await c.tx.enrollmentMove.findMany({ where: { actionId: undone, fromMembershipId: m.id } })
    const plan = planUndo(student, m, new Set(moves.map((x) => x.enrollmentId)), c.today)
    if ('error' in plan) return fail(plan.error)
    const groups = groupWarnings({ id: student.id, name: student.name }, plan.warnings)
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    const actionId = await newAction(c, student.id)
    const year = (e: EnrollmentState) => (e.countedYearSource === 'CLASS' ? m.class.studyYear : e.countedStudyYear)
    if (plan.closes) await endRows(c, actionId, 'TRANSFERRED', c.today, [plan.closes.id], plan.closeEnds)
    await c.tx.classMembership.update({
      where: { id: m.id },
      data: {
        ...(m.mistakeActionId ? { mistakeActionId: null } : { endedOn: null, endKind: null, endActionId: null }),
        ...(plan.opens && { openedAt: c.now }),
      },
    })
    await c.tx.enrollment.updateMany({
      where: { id: { in: [...plan.reopen, ...plan.moveBack].map((e) => e.id) } },
      data: { endedOn: null, endKind: null, endActionId: null },
    })
    for (const e of [...plan.moveBack, ...plan.closeMoves]) {
      await moveEnrollment(c, actionId, e, m.id, year(e))
    }
    await audit(c, [
      {
        action: 'class_student_restored',
        details: {
          actionId, undoneActionId: undone, studentId: student.id, classId: m.class.id, membershipId: m.id,
          old: { endedOn: m.endedOn, endKind: m.endKind, mistake: m.mistakeActionId !== null },
          restored: plan.reopen.map((e) => e.offering.id), movedBack: plan.moveBack.map((e) => e.offering.id),
          notRestored: plan.gone, warnings: plan.warnings,
        },
      },
      ...(plan.closes ? [{
        action: 'class_student_transferred',
        details: {
          actionId, studentId: student.id, fromClassId: plan.closes.class.id, classId: m.class.id, date: c.today,
          moved: plan.closeMoves.map((e) => e.offering.id), ended: plan.closeEnds.map((e) => e.offering.id),
        },
      }] : []),
    ])
    return { success: true, data: { gone: plan.gone } }
  })
}

/** 14.1 to 14.14 for one membership, without the withdrawal */
export function recordYearResult(
  ctx: ChangeContext, input: { membershipId: string; result: 'PASSED' | 'STAYED'; confirmed: string[] }
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const found = await loadByMembership(c, input.membershipId)
    if (!found || found.membership.mistakeActionId) return fail('academics.staleData')
    const { student, membership: m } = found
    if (m.result === input.result) return { success: true, data: null } // Sent twice (20.9)
    const warnings: Warning[] = []
    if (m.kind === 'MAIN' && !m.result && c.today <= m.class.year.semesterEnd.SECOND) warnings.push({ code: 'W13', params: {} })
    if (m.endedOn && !m.result) warnings.push({ code: 'W14', params: { label: input.result } })
    const later = student.memberships.filter((x) =>
      x.kind === 'MAIN' && !x.mistakeActionId && x.id !== m.id && x.openedAt > m.openedAt)
      .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime())[0]
    if (m.result && later) warnings.push({ code: 'W17', params: { class: later.class.name } })
    const groups = groupWarnings({ id: student.id, name: student.name }, warnings)
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    const actionId = await newAction(c, student.id)
    await c.tx.classMembership.update({
      where: { id: m.id },
      data: { result: input.result, resultActionId: actionId, ...(!m.result && { resultAt: c.now }) },
    })
    await audit(c, [{
      action: m.result ? 'year_result_changed' : 'year_result_recorded',
      details: {
        actionId, studentId: student.id, classId: m.class.id, membershipId: m.id,
        old: m.result, new: input.result, warnings,
      },
    }])
    return { success: true, data: null }
  })
}

export { openMain }
