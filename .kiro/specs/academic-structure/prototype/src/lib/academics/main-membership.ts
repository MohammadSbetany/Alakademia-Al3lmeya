import { randomUUID } from 'node:crypto'
import type { Prisma } from '@/generated/prisma/client'
import type { CountedYearSource, MembershipKind } from '@/generated/prisma/enums'
import type { MessageKey } from '@/lib/i18n'
import { toColumn } from './calendar'
import { fail, runChange, type Change, type ChangeContext, type Outcome } from './change'
import {
  countedYear, endingWith, isOpen, latestMain, needsYear3Recitation, openMain, semesterEnded, startDayAllowed,
  subjectWarnings,
} from './rules'
import {
  loadClasses, loadStudents, type ClassState, type EnrollmentState, type MembershipState, type OfferingState,
  type StudentState,
} from './state'
import { groupWarnings, unconfirmed, type Warning, type WarningGroup } from './warnings'

/** A single subject with another class, for example a repeat (8.1, 15.7) */
export type Single = { class: ClassState; offering: OfferingState; countedStudyYear?: number }

type NewEnrollment = {
  offering: OfferingState; year: number; source: CountedYearSource
  class: ClassState; kind: MembershipKind; from?: EnrollmentState
}
export type MainPlan = {
  student: StudentState
  target: ClassState
  /** The open main membership that ends as a transfer */
  closes?: MembershipState
  moves: { enrollment: EnrollmentState; year: number }[]
  ends: EnrollmentState[]
  creates: NewEnrollment[]
  warnings: Warning[]
}

/** Pure. Adding, transfer and placement all use it, and so does the preview before the dialog. */
export function planMain(
  student: StudentState, target: ClassState, offeringIds: string[], today: string,
  { date = today, singles = [] }: { date?: string; singles?: Single[] } = {}
): MainPlan | { error: MessageKey } {
  if (student.role !== 'STUDENT') return { error: 'academics.notStudent' }
  const closes = openMain(student)
  if (closes?.class.id === target.id) return { error: 'academics.alreadyInClass' }
  // The old membership ends on the same day, so it must have started by then
  if (closes && date < closes.startedOn) return { error: 'academics.transferDateInvalid' }

  const targetSubjects = target.links.filter((l) => !l.removedAt).map((l) => l.offering)
  const counted = student.enrollments.filter((e) => !e.endedOn)
  const moves: EnrollmentState[] = []
  const ends: EnrollmentState[] = []
  const pairs: { offering: OfferingState; from: EnrollmentState }[] = []
  // Judged on the transfer date. What was completed by then stays with the old class (13.7)
  for (const e of closes ? endingWith(student, closes.id, date) : []) {
    if (targetSubjects.some((o) => o.id === e.offering.id)) { moves.push(e); continue } // 13.3
    ends.push(e) // 13.4, 13.5
    const twin = targetSubjects.find((o) =>
      o.subjectId === e.offering.subjectId && o.semester === e.offering.semester && o.year.id === e.offering.year.id)
    if (twin) pairs.push({ offering: twin, from: e })
  }
  const kept = counted.filter((e) => !ends.includes(e)).map((e) => e.offering)
  const has = new Set(kept.map((o) => o.id))

  // 13.3: a moved enrollment that took its year from the class takes it from the new one
  const movedYear = (e: EnrollmentState) => (e.countedYearSource === 'CLASS' ? target.studyYear : e.countedStudyYear)
  // The student after the old class has ended: its subjects are not left out any more, and what ended is no repeat.
  // The new membership is without its subjects, because this plan still decides which of them the student takes
  const later: StudentState = closes ? {
    ...student,
    memberships: [
      ...student.memberships.map((m) => (m === closes ? { ...m, endedOn: date } : m)),
      { ...closes, id: 'new', class: { ...target, links: [] } },
    ],
    enrollments: student.enrollments.map((e) =>
      ends.includes(e) ? { ...e, endedOn: date }
        : moves.includes(e) ? { ...e, membershipId: 'new', countedStudyYear: movedYear(e) } : e),
  } : student
  const main = { classId: target.id, studyYear: target.studyYear, kind: 'MAIN' as const }
  const creates: NewEnrollment[] = []
  const add = (offering: OfferingState, from?: EnrollmentState) => {
    if (has.has(offering.id)) return // 7.14: already enrolled
    has.add(offering.id)
    const rule = from && from.countedYearSource !== 'CLASS'
      ? { year: from.countedStudyYear, source: from.countedYearSource } // Same subject, same decision
      : countedYear(later, offering, main, today)!
    creates.push({ offering, ...rule, class: target, kind: 'MAIN', from })
  }
  for (const p of pairs) add(p.offering, p.from)
  for (const id of offeringIds) {
    const offering = targetSubjects.find((o) => o.id === id)
    if (!offering) return { error: 'academics.staleData' }
    add(offering)
  }
  const extra: Warning[] = []
  for (const single of singles) {
    const { offering, class: c } = single
    if (!c.links.some((l) => !l.removedAt && l.offering.id === offering.id)) return { error: 'academics.classRequired' }
    if (has.has(offering.id)) return { error: 'academics.alreadyInOffering' }
    const rule = countedYear(later, offering, { classId: c.id, studyYear: c.studyYear, kind: 'SUBJECT_ONLY' }, today)
    const year = single.countedStudyYear ?? rule?.year
    if (!year) return { error: 'academics.studyYearRequired' }
    if (rule && rule.year !== year) extra.push({ code: 'W18', params: { studyYear: rule.year } })
    has.add(offering.id)
    creates.push({
      offering, year, source: rule?.year === year ? rule.source : 'ADMIN', class: c, kind: 'SUBJECT_ONLY',
    })
  }

  const added = creates.map((c) => c.offering)
  const warnings = [...extra, ...subjectWarnings(counted.map((e) => e.offering), [...kept, ...added], added)]
  if (!student.active) warnings.push({ code: 'W9', params: {} })
  if (needsYear3Recitation(student, target.studyYear)) warnings.push({ code: 'W11', params: {} })
  if (closes && closes.class.year.id !== target.year.id) warnings.push({ code: 'W12', params: {} })
  return {
    student, target, closes, ends, creates, warnings,
    moves: moves.map((e) => ({ enrollment: e, year: movedYear(e) })),
  }
}

/** Ends memberships and enrollments of one action. Never touches a row that has already ended. */
export async function endRows(
  c: Change, actionId: string, kind: 'LEFT' | 'REMOVED' | 'TRANSFERRED' | 'SUBJECT_REMOVED' | 'MISTAKE',
  on: string, membershipIds: string[], enrollments: { id: string; startedOn: string }[]
) {
  if (membershipIds.length > 0) {
    await c.tx.classMembership.updateMany({
      where: { id: { in: membershipIds }, endedOn: null },
      data: { endedOn: toColumn(on), endKind: kind, endActionId: actionId },
    })
  }
  for (const endedOn of new Set(enrollments.map((e) => (e.startedOn > on ? e.startedOn : on)))) {
    const ids = enrollments.filter((e) => (e.startedOn > on ? e.startedOn : on) === endedOn).map((e) => e.id)
    await c.tx.enrollment.updateMany({
      where: { id: { in: ids }, endedOn: null },
      data: { endedOn: toColumn(endedOn), endKind: kind, endActionId: actionId },
    })
  }
}

type AuditRow = { action: string; details: Prisma.InputJsonObject }
export async function audit(c: Change, rows: AuditRow[]) {
  await c.tx.auditLog.createMany({
    data: rows.map((r) => ({
      userId: c.actorId, action: r.action, ipAddress: c.ipAddress,
      details: c.automatic ? { ...r.details, automatic: true } : r.details,
    })),
  })
}

/** Saves the plans with a fixed number of queries, plus a few for each transferred student. */
async function savePlans(
  c: Change, plans: MainPlan[], groups: WarningGroup[], action: string, date = c.today
): Promise<string[]> {
  const on = toColumn(date)
  const actions = plans.map(() => randomUUID())
  await c.tx.studentAction.createMany({
    data: plans.map((p, i) => ({ id: actions[i], studentId: p.student.id, recordedById: c.actorId, createdAt: c.now })),
  })
  // Close first: the unique indexes are checked for every row at once
  for (const [i, p] of plans.entries()) {
    if (p.closes) await endRows(c, actions[i], 'TRANSFERRED', date, [p.closes.id], p.ends)
  }

  const memberships: Prisma.ClassMembershipCreateManyInput[] = []
  const enrollments: Prisma.EnrollmentCreateManyInput[] = []
  const mainIds: string[] = []
  for (const [i, p] of plans.entries()) {
    const start = { studentId: p.student.id, startedOn: on, startActionId: actions[i] }
    const mainId = randomUUID()
    mainIds.push(mainId)
    memberships.push({ id: mainId, classId: p.target.id, kind: 'MAIN', openedAt: c.now, ...start })
    const subjectOnly = new Map(p.student.memberships
      .filter((m) => m.kind === 'SUBJECT_ONLY' && isOpen(m)).map((m) => [m.class.id, m.id]))
    for (const n of p.creates) {
      let membershipId = n.kind === 'MAIN' ? mainId : subjectOnly.get(n.class.id)
      if (!membershipId) {
        membershipId = randomUUID()
        subjectOnly.set(n.class.id, membershipId)
        memberships.push({ id: membershipId, classId: n.class.id, kind: 'SUBJECT_ONLY', openedAt: c.now, ...start })
      }
      enrollments.push({
        ...start, membershipId, offeringId: n.offering.id, countedStudyYear: n.year,
        countedYearSource: n.source, transferredFromId: n.from?.id,
      })
    }
  }
  await c.tx.classMembership.createMany({ data: memberships })
  await c.tx.enrollment.createMany({ data: enrollments })
  for (const [i, p] of plans.entries()) {
    for (const m of p.moves) {
      await moveEnrollment(c, actions[i], m.enrollment, mainIds[i], m.year, date)
    }
  }
  const general = groups.find((g) => !g.student)?.warnings ?? []
  await audit(c, plans.map((p, i) => ({
    action: p.closes ? 'class_student_transferred' : action,
    details: {
      actionId: actions[i], studentId: p.student.id, classId: p.target.id, membershipId: mainIds[i],
      fromClassId: p.closes?.class.id ?? null, date,
      enrolled: p.creates.map((n) => n.offering.id), moved: p.moves.map((m) => m.enrollment.offering.id),
      ended: p.ends.map((e) => e.offering.id),
      warnings: [...general, ...(groups.find((g) => g.student?.id === p.student.id)?.warnings ?? [])],
    },
  })))
  return mainIds
}

export async function moveEnrollment(
  c: Change, actionId: string, e: EnrollmentState, to: string, countedStudyYear: number, date = c.today
) {
  await c.tx.enrollment.update({ where: { id: e.id }, data: { membershipId: to, countedStudyYear } })
  await c.tx.enrollmentMove.create({
    data: {
      enrollmentId: e.id, fromMembershipId: e.membershipId, toMembershipId: to, actionId,
      movedOn: toColumn(e.startedOn > date ? e.startedOn : date),
    },
  })
}

function endedSemesterWarnings(offerings: OfferingState[], today: string): Warning[] {
  return offerings.filter((o) => semesterEnded(o, today)).map((o) => ({ code: 'W4', params: { subject: o.subject } }))
}

export type AddResult = { added: string[]; refused: { studentId: string; name: string; error: MessageKey }[] }

/** 7.1 to 7.14 */
export function addStudents(
  ctx: ChangeContext, input: { classId: string; studentIds: string[]; offeringIds: string[]; startedOn?: string; confirmed: string[] }
): Promise<Outcome<AddResult>> {
  return runChange(ctx, async (c) => {
    const target = (await loadClasses(c.tx, [input.classId])).get(input.classId)
    if (!target) return fail('academics.staleData')
    const date = input.startedOn ?? c.today
    if (!startDayAllowed(date, target.year.startDate, c.today)) return fail('academics.startDateInvalid', 'startedOn')
    const students = await loadStudents(c.tx, input.studentIds)
    const refused: AddResult['refused'] = []
    const plans: MainPlan[] = []
    for (const id of new Set(input.studentIds)) {
      const student = students.get(id)
      if (!student) return fail('academics.staleData')
      const plan = planMain(student, target, input.offeringIds, c.today, { date })
      if ('error' in plan) refused.push({ studentId: id, name: student.name, error: plan.error })
      else {
        if (plan.closes) plan.warnings.push({ code: 'W10', params: { class: plan.closes.class.name } })
        plans.push(plan)
      }
    }
    if (plans.length === 0) return fail(refused[0].error)
    const chosen = target.links.map((l) => l.offering).filter((o) => input.offeringIds.includes(o.id))
    const groups = [
      ...groupWarnings(null, endedSemesterWarnings(chosen, c.today)),
      ...plans.flatMap((p) => groupWarnings({ id: p.student.id, name: p.student.name }, p.warnings)),
    ]
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    await savePlans(c, plans, groups, 'class_student_added', date)
    return { success: true, data: { added: plans.map((p) => p.student.id), refused } }
  })
}

/** 13.1 to 13.10 */
export function transferStudent(
  ctx: ChangeContext, input: { membershipId: string; classId: string; offeringIds: string[]; date?: string; confirmed: string[] }
): Promise<Outcome<{ membershipId: string }>> {
  return runChange(ctx, async (c) => {
    const row = await c.tx.classMembership.findUnique({ where: { id: input.membershipId } })
    const target = (await loadClasses(c.tx, [input.classId])).get(input.classId)
    const student = row && (await loadStudents(c.tx, [row.studentId])).get(row.studentId)
    if (!student || !target || openMain(student)?.id !== input.membershipId) return fail('academics.staleData')
    const date = input.date ?? c.today
    if (!startDayAllowed(date, target.year.startDate, c.today)) return fail('academics.transferDateInvalid', 'date')
    const plan = planMain(student, target, input.offeringIds, c.today, { date })
    if ('error' in plan) return fail(plan.error)
    const chosen = plan.creates.map((n) => n.offering)
    const groups = groupWarnings(
      { id: student.id, name: student.name }, [...plan.warnings, ...endedSemesterWarnings(chosen, c.today)])
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    const [membershipId] = await savePlans(c, [plan], groups, 'class_student_transferred', date)
    return { success: true, data: { membershipId } }
  })
}

/** 15.4 to 15.12. `membershipId` is the old membership with the year result */
export function placeStudent(
  ctx: ChangeContext,
  input: {
    membershipId: string; classId: string; offeringIds: string[]
    singles: { classId: string; offeringId: string; countedStudyYear?: number }[]; confirmed: string[]
  }
): Promise<Outcome<{ membershipId: string }>> {
  return runChange(ctx, async (c) => {
    const row = await c.tx.classMembership.findUnique({ where: { id: input.membershipId } })
    const classes = await loadClasses(c.tx, [input.classId, ...input.singles.map((s) => s.classId)])
    const target = classes.get(input.classId)
    const student = row && (await loadStudents(c.tx, [row.studentId])).get(row.studentId)
    const old = student && latestMain(student)
    if (!student || !target || !old?.result || old.id !== input.membershipId) return fail('academics.staleData')
    const expected = old.class.studyYear + (old.result === 'PASSED' ? 1 : 0)
    if (expected > 4) return fail('academics.staleData')
    const singles: Single[] = []
    for (const s of input.singles) {
      const cls = classes.get(s.classId)
      const offering = cls?.links.find((l) => l.offering.id === s.offeringId)?.offering
      if (!cls || !offering) return fail('academics.classRequired')
      singles.push({ class: cls, offering, countedStudyYear: s.countedStudyYear })
    }
    const plan = planMain(student, target, input.offeringIds, c.today, { singles })
    if ('error' in plan) return fail(plan.error)
    if (plan.closes) plan.warnings.push({ code: 'W10', params: { class: plan.closes.class.name } })
    if (target.studyYear !== expected || target.year.startDate <= old.class.year.startDate) {
      plan.warnings.push({ code: 'W15', params: { studyYear: expected } })
    }
    const chosen = plan.creates.map((n) => n.offering)
    const groups = groupWarnings(
      { id: student.id, name: student.name }, [...plan.warnings, ...endedSemesterWarnings(chosen, c.today)])
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    const [membershipId] = await savePlans(c, [plan], groups, 'class_student_added')
    return { success: true, data: { membershipId } }
  })
}
