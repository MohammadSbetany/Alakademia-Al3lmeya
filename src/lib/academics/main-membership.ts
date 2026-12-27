import type { CountedYearSource, MembershipKind } from '@/generated/prisma/client'
import type { MessageKey } from '@/lib/i18n'
import type { Day } from './calendar'
import { chooseYear, countedYear, countingOfferings, endingWith, needsYear3Recitation, openMain, subjectWarnings } from './rules'
import type { ClassState, EnrollmentState, MembershipState, OfferingState, StudentState, StudyYear } from './state'
import type { Warning } from './warnings'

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
  const movedYear = (e: EnrollmentState) =>
    e.countedYearSource === 'CLASS' ? target.studyYear : e.countedStudyYear
  const later: StudentState = closes
    ? {
        ...student,
        memberships: [
          ...student.memberships.map((m) => (m === closes ? { ...m, endedOn: date } : m)),
          { ...closes, id: 'new', class: { ...target, links: [] } },
        ],
        enrollments: student.enrollments.map((e) => {
          if (ends.includes(e)) return { ...e, endedOn: date }
          return moves.includes(e) ? { ...e, membershipId: 'new', countedStudyYear: movedYear(e) } : e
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
    if (!c.links.some((link) => !link.removedAt && link.offering.id === offering.id)) {
      return { error: 'academics.classRequired' }
    }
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
  warnings.push(...subjectWarnings(before, [...kept, ...added], added))
  if (!student.active) warnings.push({ code: 'W9', params: {} })
  if (needsYear3Recitation(student, target.studyYear)) warnings.push({ code: 'W11', params: {} })
  if (closes && closes.class.year.id !== target.year.id) warnings.push({ code: 'W12', params: {} })
  return {
    student,
    target,
    closes,
    moves: moves.map((enrollment) => ({ enrollment, year: movedYear(enrollment) })),
    ends,
    creates,
    warnings,
  }
}
