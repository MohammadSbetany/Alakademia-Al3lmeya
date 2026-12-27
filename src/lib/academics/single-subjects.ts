import { randomUUID } from 'node:crypto'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadByEnrollment, loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import type { MessageKey } from '@/lib/i18n'
import { hebronNow, type Day } from './calendar'
import { DONE, fail, recordChange, runChange, type Change, type Confirmed, type Op } from './change'
import { removedSince, subjectGone, type Ending } from './corrections'
import { clashWarnings, offeringsTaken, type Taken } from './lecture-clashes'
import { notBeforeStart } from './main-membership'
import {
  chooseYear, countedYear, countingOfferings, endsWithItsLast, hasOffering, isOpen, semesterEnded, subjectWarnings,
} from './rules'
import type { ClassState, EnrollmentState, MembershipState, OfferingState, StudentState, StudyYear } from './state'
import { groupWarnings, unconfirmed, warningsFor, type Warning } from './warnings'

// Single subjects of one student (Requirements 8 and 10, and 11 and 12 for one enrollment).

export type SingleSubject = {
  /** The class that the student attends it with. Null: admin did not choose one */
  classId: string | null
  offeringId: string
  /** Needed when no rule gives a study year (10.5) */
  countedStudyYear?: StudyYear
}

export type SinglePlan = {
  offering: OfferingState
  class: ClassState
  /** The open membership in this class. Without one, the student gets a subject-only membership */
  membership?: MembershipState
  year: StudyYear
  source: EnrollmentState['countedYearSource']
  /** For W24, which needs the database, so it is not in `warnings` yet */
  takes: Taken
  warnings: Warning[]
}

/**
 * 8.1 to 8.9 and 10.2 to 10.6. The pages show it before the dialog, and the operation calculates it again.
 * `replaces` is an enrollment that ends today in the same action (9.5).
 */
export function planSingle(
  student: StudentState,
  target: ClassState,
  { offeringId, countedStudyYear }: Pick<SingleSubject, 'offeringId' | 'countedStudyYear'>,
  today: Day,
  replaces?: EnrollmentState
): SinglePlan | { error: MessageKey; field?: string } {
  if (student.role !== 'STUDENT') return { error: 'academics.notStudent' }
  const offering = target.links.find((link) => link.offering.id === offeringId)?.offering
  if (!offering || !hasOffering(target, offeringId)) return { error: 'academics.classRequired', field: 'classId' }
  const before = countingOfferings(student)
  if (before.some((o) => o.id === offeringId)) return { error: 'academics.alreadyInOffering' }

  const later: StudentState = {
    ...student,
    enrollments: student.enrollments.map((e) => (e === replaces ? { ...e, endedOn: today } : e)),
  }
  const open = student.memberships.filter((m) => m.class.id === target.id && isOpen(m))
  const membership = open.find((m) => m.kind === 'MAIN') ?? open[0]
  const via = { classId: target.id, studyYear: target.studyYear, kind: membership?.kind ?? 'SUBJECT_ONLY' }
  const chosen = chooseYear(countedYear(later, offering, via, today), countedStudyYear)
  if ('error' in chosen) return { ...chosen, field: 'countedStudyYear' }

  const after = [...countingOfferings(later), offering]
  const warnings = [...chosen.warnings, ...subjectWarnings(before, after, [offering])]
  if (semesterEnded(offering, today)) warnings.push({ code: 'W4', params: { subject: offering.subject } })
  if (!student.active) warnings.push({ code: 'W9', params: {} })
  const takes = offeringsTaken([offering], after)
  return { offering, class: target, membership, year: chosen.year, source: chosen.source, takes, warnings }
}

/** W24 (spec 5, 1.6) */
async function addClashes(c: Change, plan: SinglePlan): Promise<void> {
  plan.warnings.push(...(await clashWarnings(c.tx, [plan.takes], hebronNow(c.now)))[0])
}

/** Saves the plan in its own action, with its audit entry. Returns the new enrollment */
async function saveSingle(c: Change, studentId: string, plan: SinglePlan, warnings: Warning[]): Promise<string> {
  const [actionId, enrollmentId] = [randomUUID(), randomUUID()]
  const start = { studentId, startedOn: c.today, startActionId: actionId }
  await rows.insertActions(c.tx, [{ id: actionId, studentId }], c)
  const membershipId = plan.membership?.id ?? randomUUID()
  if (!plan.membership) {
    await rows.insertMemberships(c.tx, [
      { ...start, id: membershipId, classId: plan.class.id, kind: 'SUBJECT_ONLY', openedAt: c.now },
    ])
  }
  await rows.insertEnrollments(c.tx, [
    {
      ...start, id: enrollmentId, membershipId, offeringId: plan.offering.id, countedStudyYear: plan.year,
      countedYearSource: plan.source,
    },
  ])
  await recordChange(c, [
    {
      action: 'enrollment_created',
      details: {
        actionId, studentId, classId: plan.class.id, offeringId: plan.offering.id, enrollmentId,
        countedStudyYear: plan.year, date: c.today, warnings,
      },
    },
  ])
  return enrollmentId
}

/** 8.1 to 8.9 */
export const enrollInSubject: Op<{ studentId: string } & SingleSubject & Confirmed, { enrollmentId: string }> = (
  ctx,
  { studentId, classId, confirmed, ...input }
) =>
  runChange(ctx, async (c) => {
    if (classId === null) return fail('academics.classRequired', 'classId')
    const student = (await loadStudents(c.tx, [studentId])).get(studentId)
    const target = (await loadClasses(c.tx, [classId])).get(classId)
    if (!student || !target) return fail('academics.staleData')
    const plan = planSingle(student, target, input, c.today)
    if ('error' in plan) return fail(plan.error, plan.field)
    await addClashes(c, plan)
    const groups = groupWarnings(student, plan.warnings)
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    const enrollmentId = await saveSingle(c, studentId, plan, warningsFor(groups, studentId))
    return { success: true, data: { enrollmentId } }
  })

type Found = NonNullable<Awaited<ReturnType<typeof loadByEnrollment>>>

/** W4 (11.1): the semester is over, so this was recorded late, or the subject was added to it by mistake */
const endedWarnings = ({ offering }: EnrollmentState, today: Day): Warning[] =>
  semesterEnded(offering, today) ? [{ code: 'W4', params: { subject: offering.subject } }] : []

/** Ends the enrollment, and with `endsMembership` its subject-only membership too, in one action (8.10) */
async function saveEnd(
  c: Change,
  { student, enrollment, membership }: Found,
  { kind, reason, ...ending }: Ending,
  endsMembership: boolean,
  warnings: Warning[]
): Promise<void> {
  // A completed subject of a class that the student left: a later day would give access again (21.7)
  const left = membership.endedOn
  const endedOn = left && left < ending.endedOn ? notBeforeStart(enrollment, left) : ending.endedOn
  const actionId = randomUUID()
  await rows.insertActions(c.tx, [{ id: actionId, studentId: student.id, reason }], c)
  await rows.endEnrollments(c.tx, kind, [{ id: enrollment.id, endedOn, actionId }])
  if (endsMembership) await rows.endMemberships(c.tx, kind, [{ id: membership.id, endedOn, actionId }])
  await recordChange(c, [
    {
      action: 'enrollment_ended',
      details: {
        actionId, studentId: student.id, classId: membership.class.id, offeringId: enrollment.offering.id,
        enrollmentId: enrollment.id, kind, reason, date: endedOn, membershipEnded: endsMembership, warnings,
      },
    },
  ])
}

/** 11.1 to 11.4, 11.8 and 8.10. The chosen enrollment always ends, also a completed one */
export const endEnrollment: Op<{ enrollmentId: string } & Ending & Confirmed> = (
  ctx,
  { enrollmentId, confirmed, ...ending }
) =>
  runChange(ctx, async (c) => {
    const reason = ending.reason.trim()
    if (!reason) return fail('academics.reasonRequired', 'reason')
    const found = await loadByEnrollment(c.tx, enrollmentId)
    if (!found || found.enrollment.endedOn) return fail('academics.staleData')
    const { student, enrollment, membership } = found
    // An enrollment that moved is older than its membership
    const first = enrollment.startedOn > membership.startedOn ? enrollment.startedOn : membership.startedOn
    if (ending.endedOn > c.today || ending.endedOn < first) return fail('academics.endDateInvalid', 'endedOn')
    const groups = groupWarnings(student, endedWarnings(enrollment, c.today))
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    const endsMembership = endsWithItsLast(student, membership, [enrollment])
    await saveEnd(c, found, { ...ending, reason }, endsMembership, warningsFor(groups, student.id))
    return DONE
  })

/** 12.2 to 12.5. In a class that ended early or was a mistake, the page offers the undo of the membership */
export const undoEnrollment: Op<{ enrollmentId: string; undoes?: string } & Confirmed> = (
  ctx,
  { enrollmentId, confirmed, undoes }
) =>
  runChange(ctx, async (c) => {
    const found = await loadByEnrollment(c.tx, enrollmentId)
    if (!found?.enrollment.endedOn) return fail('academics.staleData')
    if (undoes && undoes !== found.enrollment.endActionId) return fail('academics.staleData')
    const { student, enrollment, membership } = found
    if (membership.endedOn || membership.mistakeActionId) return fail('academics.staleData')
    const { offering } = enrollment
    if (removedSince(membership.class, enrollment, enrollment.endedAt)) {
      return { success: false, ...subjectGone([enrollment]) }
    }
    const before = countingOfferings(student)
    if (before.some((o) => o.id === offering.id)) return fail('academics.alreadyInOffering')
    const warnings = subjectWarnings(before, [...before, offering], [offering])
    if (!student.active) warnings.push({ code: 'W9', params: {} })
    const [clashes] = await clashWarnings(c.tx, [offeringsTaken([offering], before)], hebronNow(c.now))
    const groups = groupWarnings(student, [...warnings, ...clashes])
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    const actionId = randomUUID()
    await rows.insertActions(c.tx, [{ id: actionId, studentId: student.id }], c)
    await rows.reopenEnrollments(c.tx, [enrollmentId])
    await recordChange(c, [
      {
        action: 'enrollment_restored',
        details: {
          actionId, undoneActionId: enrollment.endActionId, studentId: student.id, classId: membership.class.id,
          offeringId: offering.id, enrollmentId, date: c.today, old: { endedOn: enrollment.endedOn },
          warnings: warningsFor(groups, student.id),
        },
      },
    ])
    return DONE
  })

type Replacement = { enrollmentId: string; reason: string } & SingleSubject

/** 9.5: ends one subject today and starts another one, both or neither. W1 looks at the final count */
export const replaceSubject: Op<Replacement & Confirmed, { enrollmentId: string }> = (
  ctx,
  { enrollmentId, classId, confirmed, ...input }
) =>
  runChange(ctx, async (c) => {
    const reason = input.reason.trim()
    if (!reason) return fail('academics.reasonRequired', 'reason')
    if (classId === null) return fail('academics.classRequired', 'classId')
    const found = await loadByEnrollment(c.tx, enrollmentId)
    const target = (await loadClasses(c.tx, [classId])).get(classId)
    if (!found || found.enrollment.endedOn || !target) return fail('academics.staleData')
    const { student, enrollment, membership } = found
    const plan = planSingle(student, target, input, c.today, enrollment)
    if ('error' in plan) return fail(plan.error, plan.field)
    await addClashes(c, plan)
    const endWarnings = endedWarnings(enrollment, c.today)
    const groups = groupWarnings(student, [...endWarnings, ...plan.warnings])
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    // A subject-only membership goes on when the new subject is with the same class
    const endsMembership = endsWithItsLast(student, membership, [enrollment]) && plan.membership !== membership
    await saveEnd(c, found, { kind: 'REMOVED', reason, endedOn: c.today }, endsMembership, endWarnings)
    return { success: true, data: { enrollmentId: await saveSingle(c, student.id, plan, plan.warnings) } }
  })

/** 10.6, for every enrollment, also an ended one. The year of the rule gets the source of the rule back */
export const changeCountedYear: Op<
  { enrollmentId: string; countedStudyYear: StudyYear; was?: StudyYear } & Confirmed
> = (ctx, { enrollmentId, countedStudyYear, confirmed, was }) =>
  runChange(ctx, async (c) => {
    const found = await loadByEnrollment(c.tx, enrollmentId)
    if (!found) return fail('academics.staleData')
    const { student, enrollment, membership } = found
    // The page showed another year: someone has changed it since then
    if (was && was !== enrollment.countedStudyYear && countedStudyYear !== enrollment.countedStudyYear) {
      return fail('academics.staleData')
    }
    const { class: from, kind } = membership
    const via = { classId: from.id, studyYear: from.studyYear, kind }
    const rule = countedYear(student, enrollment.offering, via, c.today, enrollmentId)
    const chosen = chooseYear(rule, countedStudyYear)
    if ('error' in chosen) return fail(chosen.error)
    const { year, source } = chosen
    const old = { countedStudyYear: enrollment.countedStudyYear, countedYearSource: enrollment.countedYearSource }
    // The same year again. Only a rule that agrees with it now can still take the place of admin's choice
    if (year === old.countedStudyYear && (source === 'ADMIN' || source === old.countedYearSource)) return DONE
    const groups = groupWarnings(student, chosen.warnings)
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }

    const actionId = randomUUID()
    await rows.insertActions(c.tx, [{ id: actionId, studentId: student.id }], c)
    await rows.saveCountedYear(c.tx, enrollmentId, year, source)
    await recordChange(c, [
      {
        action: 'enrollment_study_year_changed',
        details: {
          actionId, studentId: student.id, classId: from.id, offeringId: enrollment.offering.id, enrollmentId, old,
          new: { countedStudyYear: year, countedYearSource: source }, date: c.today,
          warnings: warningsFor(groups, student.id),
        },
      },
    ])
    return DONE
  })
