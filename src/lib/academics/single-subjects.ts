import { randomUUID } from 'node:crypto'
import * as rows from '@/lib/db/queries/academic-changes'
import { loadClasses, loadStudents } from '@/lib/db/queries/academic-state'
import type { MessageKey } from '@/lib/i18n'
import type { Day } from './calendar'
import { fail, recordChange, runChange, type Change, type Confirmed, type Op } from './change'
import { chooseYear, countedYear, countingOfferings, hasOffering, isOpen, semesterEnded, subjectWarnings } from './rules'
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
  warnings: Warning[]
}

/** 8.1 to 8.9 and 10.2 to 10.6. The pages show it before the dialog, and the operation calculates it again */
export function planSingle(
  student: StudentState,
  target: ClassState,
  { offeringId, countedStudyYear }: Pick<SingleSubject, 'offeringId' | 'countedStudyYear'>,
  today: Day
): SinglePlan | { error: MessageKey; field?: string } {
  if (student.role !== 'STUDENT') return { error: 'academics.notStudent' }
  const offering = target.links.find((link) => link.offering.id === offeringId)?.offering
  if (!offering || !hasOffering(target, offeringId)) return { error: 'academics.classRequired', field: 'classId' }
  const before = countingOfferings(student)
  if (before.some((o) => o.id === offeringId)) return { error: 'academics.alreadyInOffering' }

  const open = student.memberships.filter((m) => m.class.id === target.id && isOpen(m))
  const membership = open.find((m) => m.kind === 'MAIN') ?? open[0]
  const via = { classId: target.id, studyYear: target.studyYear, kind: membership?.kind ?? 'SUBJECT_ONLY' }
  const chosen = chooseYear(countedYear(student, offering, via, today), countedStudyYear)
  if ('error' in chosen) return { ...chosen, field: 'countedStudyYear' }

  const warnings = [...chosen.warnings, ...subjectWarnings(before, [...before, offering], [offering])]
  if (semesterEnded(offering, today)) warnings.push({ code: 'W4', params: { subject: offering.subject } })
  if (!student.active) warnings.push({ code: 'W9', params: {} })
  return { offering, class: target, membership, year: chosen.year, source: chosen.source, warnings }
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
    const groups = groupWarnings(student, plan.warnings)
    const stop = unconfirmed(groups, confirmed, c.automatic)
    if (stop) return { success: false, warnings: stop }
    const enrollmentId = await saveSingle(c, studentId, plan, warningsFor(groups, studentId))
    return { success: true, data: { enrollmentId } }
  })
