import { randomUUID } from 'node:crypto'
import type { CountedYearSource, MembershipKind, Prisma } from '@/generated/prisma/client'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadByMembership, loadByMemberships, loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import type { MessageKey } from '@/lib/i18n'
import { hebronNow, type Day } from './calendar'
import {
  fail, recordChange, runChange, type Change, type Confirmed, type Op, type Outcome, type RefusedStudent,
} from './change'
import { clashWarnings, offeringsTaken, type Taken } from './lecture-clashes'
import {
  chooseYear, countedYear, countingOfferings, endingWith, hasOffering, isOpen, latestMain, needsYear3Recitation,
  openMain, overlapWarnings, semesterEnded, startDayAllowed, subjectWarnings, yearWithClass,
} from './rules'
import type { SingleSubject } from './single-subjects'
import type { ClassState, EnrollmentState, MembershipState, OfferingState, StudentState, StudyYear } from './state'
import { groupWarnings, unconfirmed, warningsFor, type Warning, type WarningGroup } from './warnings'

// Adding, transfer and placement: all three open a main membership.

/** A single subject with another class, for example a repeat (8.1, 15.7) */
export type Single = { class: ClassState; offering: OfferingState; countedStudyYear?: StudyYear }

type PlannedEnrollment = {
  offering: OfferingState
  year: StudyYear
  source: CountedYearSource
  /** The class that the student takes it with */
  class: ClassState
  kind: MembershipKind
  /** The enrollment in the old class that it continues (13.4) */
  from?: EnrollmentState
}

export type MainPlan = {
  student: StudentState
  target: ClassState
  /** The open main membership that ends as a transfer */
  closes?: MembershipState
  moves: { enrollment: EnrollmentState; year: StudyYear }[]
  ends: EnrollmentState[]
  creates: PlannedEnrollment[]
  /** For W24, which needs the database, so it is not in `warnings` yet */
  takes: Taken
  warnings: Warning[]
}

/**
 * What happens when the student gets a main membership in `target` on `date`. The pages show it before the
 * dialog, and the operations calculate it again. W4, W10 and W15 depend on the operation, so they are not here.
 */
export function planMain(
  student: StudentState,
  target: ClassState,
  offeringIds: string[],
  today: Day,
  { date = today, singles = [] }: { date?: Day; singles?: Single[] } = {}
): MainPlan | { error: MessageKey } {
  if (student.role !== 'STUDENT') return { error: 'academics.notStudent' }
  const closes = openMain(student)
  if (closes?.class.id === target.id) return { error: 'academics.alreadyInClass' }
  // The old membership ends on the same day, so it must have started by then
  if (closes && date < closes.startedOn) return { error: 'academics.transferDateInvalid' }

  // 1. The old class. What was completed on the transfer date stays with it (13.7)
  const targetOfferings = target.links.filter((link) => !link.removedAt).map((link) => link.offering)
  const moves: EnrollmentState[] = []
  const ends: EnrollmentState[] = []
  const continued: { offering: OfferingState; from: EnrollmentState }[] = []
  for (const e of closes ? endingWith(student, closes.id, date) : []) {
    if (targetOfferings.some((o) => o.id === e.offering.id)) {
      moves.push(e) // 13.3
      continue
    }
    ends.push(e) // 13.4, 13.5
    const twin = targetOfferings.find(
      (o) =>
        o.subjectId === e.offering.subjectId &&
        o.semester === e.offering.semester &&
        o.year.id === e.offering.year.id
    )
    if (twin) continued.push({ offering: twin, from: e })
  }

  // 2. The student after the old class has ended: its subjects are not left out, and what ended is no repeat.
  // The new membership is without its subjects, because this plan still decides which of them the student takes
  const later: StudentState = closes
    ? {
        ...student,
        memberships: [
          ...student.memberships.map((m) => (m === closes ? { ...m, endedOn: date } : m)),
          { ...closes, id: 'new', class: { ...target, links: [] } },
        ],
        enrollments: student.enrollments.map((e) => {
          if (ends.includes(e)) return { ...e, endedOn: date }
          return moves.includes(e) ? { ...e, membershipId: 'new', countedStudyYear: yearWithClass(e, target) } : e
        }),
      }
    : student

  // 3. The new enrollments
  const before = countingOfferings(student)
  const kept = before.filter((o) => !ends.some((e) => e.offering.id === o.id))
  const taken = new Set(kept.map((o) => o.id))
  const creates: PlannedEnrollment[] = []
  const add = (offering: OfferingState, from?: EnrollmentState) => {
    if (taken.has(offering.id)) return // 7.14: the student has it already
    taken.add(offering.id)
    const via = { classId: target.id, studyYear: target.studyYear, kind: 'MAIN' as const }
    const rule =
      from && from.countedYearSource !== 'CLASS'
        ? { year: from.countedStudyYear, source: from.countedYearSource } // The same subject, the same decision
        : countedYear(later, offering, via, today)! // Never null for a main membership
    creates.push({ offering, ...rule, class: target, kind: 'MAIN', from })
  }
  for (const { offering, from } of continued) add(offering, from)
  for (const id of offeringIds) {
    const offering = targetOfferings.find((o) => o.id === id)
    if (!offering) return { error: 'academics.staleData' }
    add(offering)
  }

  const warnings: Warning[] = []
  for (const { class: c, offering, countedStudyYear } of singles) {
    if (!hasOffering(c, offering.id)) return { error: 'academics.classRequired' }
    if (taken.has(offering.id)) return { error: 'academics.alreadyInOffering' }
    // With the new class itself, it belongs to the main membership
    const kind = c.id === target.id ? 'MAIN' : 'SUBJECT_ONLY'
    const rule = countedYear(later, offering, { classId: c.id, studyYear: c.studyYear, kind }, today)
    const chosen = chooseYear(rule, countedStudyYear)
    if ('error' in chosen) return chosen
    warnings.push(...chosen.warnings)
    taken.add(offering.id)
    creates.push({ offering, year: chosen.year, source: chosen.source, class: c, kind })
  }

  // 4. The rules, from the enrollments before and after
  const added = creates.map((e) => e.offering)
  const after = [...kept, ...added]
  warnings.push(...subjectWarnings(before, after, added))
  if (!student.active) warnings.push({ code: 'W9', params: {} })
  if (needsYear3Recitation(student, target.studyYear)) warnings.push({ code: 'W11', params: {} })
  if (closes && closes.class.year.id !== target.year.id) warnings.push({ code: 'W12', params: {} })
  // The old class ends on the day on which the new one starts
  const others = student.memberships.filter((m) => m !== closes)
  warnings.push(...overlapWarnings({ class: target, startedOn: date, endedOn: null, endKind: null }, others))
  return {
    student,
    target,
    closes,
    moves: moves.map((enrollment) => ({ enrollment, year: yearWithClass(enrollment, target) })),
    ends,
    creates,
    takes: offeringsTaken([...moves.map((e) => e.offering), ...added], after),
    warnings,
  }
}

/** An enrollment that started after the chosen day ends, or moves, on its own first day */
export const notBeforeStart = (e: EnrollmentState, day: Day): Day => (e.startedOn > day ? e.startedOn : day)

/**
 * Saves the plans with the same number of queries for one student and for many. Returns the new main
 * memberships in the same order.
 */
async function savePlans(c: Change, plans: MainPlan[], date: Day, groups: WarningGroup[]): Promise<string[]> {
  const memberships: rows.NewMembership[] = []
  const enrollments: rows.NewEnrollment[] = []
  const saved = plans.map((plan) => ({ plan, actionId: randomUUID(), mainId: randomUUID() }))
  for (const { plan, actionId, mainId } of saved) {
    const start = { studentId: plan.student.id, startedOn: date, startActionId: actionId }
    memberships.push({ ...start, id: mainId, classId: plan.target.id, kind: 'MAIN', openedAt: c.now })
    const singles = new Map(
      plan.student.memberships
        .filter((m) => m.kind === 'SUBJECT_ONLY' && isOpen(m))
        .map((m) => [m.class.id, m.id])
    )
    for (const e of plan.creates) {
      let membershipId = e.kind === 'MAIN' ? mainId : singles.get(e.class.id)
      if (!membershipId) {
        membershipId = randomUUID()
        singles.set(e.class.id, membershipId)
        memberships.push({
          ...start, id: membershipId, classId: e.class.id, kind: 'SUBJECT_ONLY', openedAt: c.now,
        })
      }
      enrollments.push({
        ...start, id: randomUUID(), membershipId, offeringId: e.offering.id, countedStudyYear: e.year,
        countedYearSource: e.source, transferredFromId: e.from?.id,
      })
    }
  }

  await rows.insertActions(c.tx, saved.map((s) => ({ id: s.actionId, studentId: s.plan.student.id })), c)
  // The old ones first: the unique indexes allow one open main membership, and one enrollment per offering
  await rows.endMemberships(
    c.tx, 'TRANSFERRED',
    saved.flatMap(({ plan, actionId }) => (plan.closes ? [{ id: plan.closes.id, endedOn: date, actionId }] : []))
  )
  await rows.endEnrollments(
    c.tx, 'TRANSFERRED',
    saved.flatMap(({ plan, actionId }) =>
      plan.ends.map((e) => ({ id: e.id, endedOn: notBeforeStart(e, date), actionId }))
    )
  )
  await rows.insertMemberships(c.tx, memberships)
  await rows.insertEnrollments(c.tx, enrollments)
  await rows.moveEnrollments(
    c.tx,
    saved.flatMap(({ plan, actionId, mainId }) =>
      plan.moves.map(({ enrollment: e, year }) => ({
        enrollmentId: e.id, fromMembershipId: e.membershipId, toMembershipId: mainId, countedStudyYear: year,
        movedOn: notBeforeStart(e, date), actionId,
      }))
    ),
    c.now
  )

  await recordChange(
    c,
    saved.map(({ plan, actionId, mainId }) => ({
      action: plan.closes ? 'class_student_transferred' : 'class_student_added',
      details: {
        actionId, studentId: plan.student.id, classId: plan.target.id, membershipId: mainId, date,
        enrolled: plan.creates.map((e) => e.offering.id),
        ...(plan.closes && {
          fromClassId: plan.closes.class.id,
          moved: plan.moves.map((m) => m.enrollment.offering.id),
          ended: plan.ends.map((e) => e.offering.id),
        }),
        warnings: [...warningsFor(groups), ...warningsFor(groups, plan.student.id)],
      },
    }))
  )
  return saved.map((s) => s.mainId)
}

/** W4, once for each subject. It looks at today, also with an earlier start date */
function endedSubjects(created: PlannedEnrollment[], today: Day): Warning[] {
  const offerings = new Map(created.map((e) => [e.offering.id, e.offering])).values()
  return [...offerings]
    .filter((o) => semesterEnded(o, today))
    .map((o) => ({ code: 'W4', params: { subject: o.subject } }))
}

/** W24 (spec 5, 1.6), with one query for all plans */
async function addClashes(c: Change, plans: MainPlan[]): Promise<void> {
  const clashes = await clashWarnings(c.tx, plans.map((plan) => plan.takes), hebronNow(c.now))
  for (const [i, plan] of plans.entries()) plan.warnings.push(...clashes[i])
}

/** For several students: W4 once for the class, and one group for each student */
const groupsOf = (plans: MainPlan[], today: Day): WarningGroup[] => [
  ...groupWarnings(null, endedSubjects(plans.flatMap((plan) => plan.creates), today)),
  ...plans.flatMap(({ student, warnings }) => groupWarnings(student, warnings)),
]

type NewStudents = { classId: string; studentIds: string[]; offeringIds: string[]; startedOn: Day }
export type AddResult = { added: string[]; refused: RefusedStudent[] }

/** 7.1 to 7.17. The students who can be added are saved, and the result names the others */
export const addStudents: Op<NewStudents & Confirmed, AddResult> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const target = (await loadClasses(c.tx, [input.classId])).get(input.classId)
    if (!target) return fail('academics.staleData')
    const { startedOn } = input
    if (!startDayAllowed(startedOn, target.year.startDate, c.today)) {
      return fail('academics.startDateInvalid', 'startedOn')
    }
    const students = await loadStudents(c.tx, input.studentIds)
    const refused: RefusedStudent[] = []
    const plans: MainPlan[] = []
    for (const studentId of new Set(input.studentIds)) {
      const student = students.get(studentId)
      if (!student) return fail('academics.staleData')
      const plan = planMain(student, target, input.offeringIds, c.today, { date: startedOn })
      if ('error' in plan) {
        if (plan.error === 'academics.staleData') return fail(plan.error) // The class has changed, for everyone
        refused.push({ studentId, name: student.name, error: plan.error })
        continue
      }
      if (plan.closes) plan.warnings.push({ code: 'W10', params: { class: plan.closes.class.name } })
      plans.push(plan)
    }
    if (plans.length === 0) return fail(refused[0].error)

    await addClashes(c, plans)
    const groups = groupsOf(plans, c.today)
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    await savePlans(c, plans, startedOn, groups)
    return { success: true, data: { added: plans.map((plan) => plan.student.id), refused } }
  })

type Transfer = { membershipId: string; classId: string; offeringIds: string[]; date: Day }

/** 13.1 to 13.11. No W10: closing the old class is what admin asks for */
export const transferStudent: Op<Transfer & Confirmed, { membershipId: string }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const target = (await loadClasses(c.tx, [input.classId])).get(input.classId)
    const found = await loadByMembership(c.tx, input.membershipId)
    if (!target || !found || openMain(found.student) !== found.membership) return fail('academics.staleData')
    const { student } = found
    const { date } = input
    if (!startDayAllowed(date, target.year.startDate, c.today)) return fail('academics.transferDateInvalid', 'date')
    const plan = planMain(student, target, input.offeringIds, c.today, { date })
    if ('error' in plan) {
      return fail(plan.error, plan.error === 'academics.transferDateInvalid' ? 'date' : undefined)
    }
    await addClashes(c, [plan])
    const groups = groupWarnings(student, [...plan.warnings, ...endedSubjects(plan.creates, c.today)])
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    const [membershipId] = await savePlans(c, [plan], date, groups)
    return { success: true, data: { membershipId } }
  })

export type Placement = {
  /** The old membership with the year result */
  membershipId: string
  classId: string
  offeringIds: string[]
  /** Subjects with other classes, for example to repeat them (15.7) */
  singles: SingleSubject[]
}
type PlacementPlan = { plan: MainPlan; groups: WarningGroup[] }

/** 15.1: this membership still waits. Null after a new class, a withdrawn result, a mistake, or year 4 */
export function waitingStudyYear(student: StudentState, old: MembershipState): StudyYear | null {
  if (latestMain(student) !== old || !old.result) return null
  if (old.result === 'STAYED') return old.class.studyYear
  return old.class.studyYear < 4 ? ((old.class.studyYear + 1) as StudyYear) : null
}

/** W10 and W15, with the warnings of the plan */
function placementWarnings({ target, closes, warnings }: MainPlan, old: MembershipState, studyYear: StudyYear): Warning[] {
  const all = [...warnings]
  if (closes) all.push({ code: 'W10', params: { class: closes.class.name } })
  if (target.studyYear !== studyYear || target.year.startDate <= old.class.year.startDate) {
    all.push({ code: 'W15', params: { studyYear } })
  }
  return all
}

/** 15.4 to 15.11. `found`: the old membership with its student */
function planOne(
  found: { student: StudentState; membership: MembershipState } | undefined,
  classes: Map<string, ClassState>,
  { classId, offeringIds, singles }: Placement,
  today: Day
): PlacementPlan | { error: MessageKey } {
  const target = classes.get(classId)
  const studyYear = found && waitingStudyYear(found.student, found.membership)
  if (!target || !studyYear) return { error: 'academics.staleData' }
  const chosen: Single[] = []
  for (const { classId: id, offeringId, countedStudyYear } of singles) {
    const singleClass = id === null ? undefined : classes.get(id)
    const offering = singleClass?.links.find((link) => link.offering.id === offeringId)?.offering
    if (!singleClass || !offering) return { error: 'academics.classRequired' }
    chosen.push({ class: singleClass, offering, countedStudyYear })
  }
  const { student, membership } = found
  const plan = planMain(student, target, offeringIds, today, { singles: chosen })
  if ('error' in plan) return plan
  const warnings = [...placementWarnings(plan, membership, studyYear), ...endedSubjects(plan.creates, today)]
  return { plan, groups: groupWarnings(student, warnings) }
}

/**
 * What placeStudentsIn() would save for each one, in the same order, and its warnings, without a change. Spec 8 shows the warnings
 * of an automatic placement that was stopped. Without W24, because that never stops one (spec 5, 1.7).
 */
export async function planPlacements(
  tx: Prisma.TransactionClient,
  placements: Placement[],
  today: Day
): Promise<(PlacementPlan | { error: MessageKey })[]> {
  const found = await loadByMemberships(tx, placements.map((p) => p.membershipId))
  const classIds = placements.flatMap(({ classId, singles }) => [classId, ...singles.flatMap((s) => s.classId ?? [])])
  const classes = await loadClasses(tx, [...new Set(classIds)])
  const byId = new Map(found.map((x) => [x.membership.id, x]))
  return placements.map((p) => planOne(byId.get(p.membershipId), classes, p, today))
}
export const planPlacement = async (tx: Prisma.TransactionClient, placement: Placement, today: Day) =>
  (await planPlacements(tx, [placement], today))[0]

/**
 * Inside a change that is open already, for spec 8 (21.10): at most one placement for each student, with the same number of queries for
 * one and for many. A student who is stopped is left out, and the others are saved. Not for Server Actions
 */
export async function placeStudentsIn(
  c: Change,
  placements: Placement[],
  confirmed: string[]
): Promise<Outcome<{ membershipId: string }>[]> {
  const planned = await planPlacements(c.tx, placements, c.today)
  const takes = planned.map((p) => ('error' in p ? { touched: [], others: [] } : p.plan.takes))
  const clashes = await clashWarnings(c.tx, takes, hebronNow(c.now))
  const checked = planned.map((p, i): PlacementPlan | { refused: Outcome<never> } => {
    if ('error' in p) return { refused: fail(p.error) }
    const { student } = p.plan
    const groups = groupWarnings(student, [...warningsFor(p.groups, student.id), ...clashes[i]])
    const stop = unconfirmed(groups, confirmed, c.automatic)
    return stop ? { refused: { success: false, warnings: stop } } : { plan: p.plan, groups }
  })
  const ready = checked.flatMap((x) => ('plan' in x ? [x] : []))
  const saved = ready.length > 0 ? await savePlans(c, ready.map((x) => x.plan), c.today, ready.flatMap((x) => x.groups)) : []
  const ids = saved.values()
  return checked.map((x) => ('plan' in x ? { success: true, data: { membershipId: ids.next().value! } } : x.refused))
}

export const placeStudentIn = async (c: Change, { confirmed, ...placement }: Placement & Confirmed): Promise<Outcome<{ membershipId: string }>> =>
  (await placeStudentsIn(c, [placement], confirmed))[0]

/** 15.4 to 15.11. Everything together or nothing. A student who was placed since then does not wait any more */
export const placeStudent: Op<Placement & Confirmed, { membershipId: string }> = (ctx, input) =>
  runChange(ctx, (c) => placeStudentIn(c, input))

type Placements = { membershipIds: string[]; classId: string }

/**
 * 15.12: every student gets all subjects of the class. Someone who took one of them before is refused, because
 * admin must decide which ones to repeat. The others are placed.
 */
export const placeStudents: Op<Placements & Confirmed, { refused: RefusedStudent[] }> = (ctx, input) =>
  runChange(ctx, async (c) => {
    const ids = [...new Set(input.membershipIds)]
    const target = (await loadClasses(c.tx, [input.classId])).get(input.classId)
    const all = await loadByMemberships(c.tx, ids)
    if (!target || all.length < ids.length) return fail('academics.staleData')
    const offerings = target.links.filter((link) => !link.removedAt).map((link) => link.offering)
    const refused: RefusedStudent[] = []
    const plans: MainPlan[] = []
    for (const { student, membership } of all) {
      const studyYear = waitingStudyYear(student, membership)
      if (!studyYear) return fail('academics.staleData') // Placed since the page was opened, for example
      const taken = new Set(countingOfferings(student).map((o) => o.subjectId))
      const plan = offerings.some((o) => taken.has(o.subjectId))
        ? { error: 'academics.needsOwnPlacement' as const }
        : planMain(student, target, offerings.map((o) => o.id), c.today)
      if ('error' in plan) refused.push({ studentId: student.id, name: student.name, error: plan.error })
      else plans.push({ ...plan, warnings: placementWarnings(plan, membership, studyYear) })
    }
    if (plans.length === 0) return fail(refused[0].error)

    await addClashes(c, plans)
    const groups = groupsOf(plans, c.today)
    const stop = unconfirmed(groups, input.confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    await savePlans(c, plans, c.today, groups)
    return { success: true, data: { refused } }
  })
