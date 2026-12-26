import { randomUUID } from 'node:crypto'
import { fail, runChange, type ChangeContext, type Outcome } from './change'
import { audit, endRows } from './main-membership'
import { isOpen, semesterEnded, subjectWarnings } from './rules'
import { loadStudents } from './state'
import { groupWarnings, unconfirmed, type Warning } from './warnings'
import type { Change } from './change'

async function loadByEnrollment(c: Change, enrollmentId: string) {
  const row = await c.tx.enrollment.findUnique({ where: { id: enrollmentId } })
  const student = row && (await loadStudents(c.tx, [row.studentId])).get(row.studentId)
  const enrollment = student?.enrollments.find((e) => e.id === enrollmentId)
  const membership = student?.memberships.find((m) => m.id === enrollment?.membershipId)
  return student && enrollment && membership ? { student, enrollment, membership } : null
}

/** 11.1 to 11.5, 11.8, 8.10 for one enrollment. Also for a completed one, with W4 */
export function endEnrollment(
  ctx: ChangeContext,
  input: { enrollmentId: string; kind: 'LEFT' | 'REMOVED'; reason: string; endedOn: string; confirmed: string[] }
): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const reason = input.reason.trim()
    if (!reason) return fail('academics.reasonRequired', 'reason')
    const found = await loadByEnrollment(c, input.enrollmentId)
    if (!found || found.enrollment.endedOn) return fail('academics.staleData')
    const { student, enrollment: e, membership: m } = found
    // A moved enrollment is older than its membership
    const first = e.startedOn > m.startedOn ? e.startedOn : m.startedOn
    if (input.endedOn > c.today || input.endedOn < first) return fail('academics.endDateInvalid', 'endedOn')
    const warnings: Warning[] = semesterEnded(e.offering, c.today) ? [{ code: 'W4', params: { subject: e.offering.subject } }] : []
    const stop = unconfirmed(groupWarnings({ id: student.id, name: student.name }, warnings), input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    // 8.10: nothing is left in a subject-only membership
    const empty = m.kind === 'SUBJECT_ONLY' && isOpen(m)
      && !student.enrollments.some((x) => x.membershipId === m.id && x.id !== e.id && !x.endedOn)
    const actionId = randomUUID()
    await c.tx.studentAction.create({ data: { id: actionId, studentId: student.id, reason, recordedById: c.actorId, createdAt: c.now } })
    await endRows(c, actionId, input.kind, input.endedOn, empty ? [m.id] : [], [e])
    await audit(c, [{ action: 'enrollment_ended', details: {
      actionId, studentId: student.id, classId: m.class.id, offeringId: e.offering.id, enrollmentId: e.id, reason, date: input.endedOn, warnings,
    } }])
    return { success: true, data: null }
  })
}

/** 12.2 to 12.5 */
export function undoEnrollment(ctx: ChangeContext, input: { enrollmentId: string; confirmed: string[] }): Promise<Outcome<null>> {
  return runChange(ctx, async (c) => {
    const found = await loadByEnrollment(c, input.enrollmentId)
    if (!found?.enrollment.endedOn || found.membership.endedOn || found.membership.mistakeActionId) return fail('academics.staleData')
    const { student, enrollment: e, membership: m } = found
    if (!m.class.links.some((l) => !l.removedAt && l.offering.id === e.offering.id)) return fail('academics.note.subjectGone')
    const before = student.enrollments.filter((x) => !x.endedOn).map((x) => x.offering)
    if (before.some((o) => o.id === e.offering.id)) return fail('academics.alreadyInOffering')
    const warnings = subjectWarnings(before, [...before, e.offering], [e.offering])
    if (!student.active) warnings.push({ code: 'W9', params: {} })
    const stop = unconfirmed(groupWarnings({ id: student.id, name: student.name }, warnings), input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    await c.tx.enrollment.update({ where: { id: e.id }, data: { endedOn: null, endKind: null, endActionId: null } })
    await audit(c, [{ action: 'enrollment_restored', details: { studentId: student.id, enrollmentId: e.id, undoneActionId: e.endActionId, warnings } }])
    return { success: true, data: null }
  })
}
