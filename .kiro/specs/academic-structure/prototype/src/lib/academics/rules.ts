import type { CountedYearSource, MembershipKind } from '@/generated/prisma/enums'
import type { Day } from './calendar'
import type { EnrollmentState, MembershipState, OfferingState, StudentState } from './state'
import type { Warning } from './warnings'

export const MAX_SUBJECTS_PER_SEMESTER = 3

// ---- Status: calculated, never stored ----

export type MembershipStatus = 'MISTAKE' | 'PASSED' | 'STAYED' | 'LEFT' | 'CURRENT'
export function membershipStatus(m: Pick<MembershipState, 'mistakeActionId' | 'result' | 'endedOn'>): MembershipStatus {
  if (m.mistakeActionId) return 'MISTAKE'
  if (m.result) return m.result
  return m.endedOn ? 'LEFT' : 'CURRENT'
}
export const isOpen = (m: MembershipState) => membershipStatus(m) === 'CURRENT'

export const semesterEnded = (o: OfferingState, today: Day) => today > o.year.semesterEnd[o.semester]

export type EnrollmentStatus = 'ENDED' | 'COMPLETED' | 'ACTIVE'
export function enrollmentStatus(s: StudentState, e: EnrollmentState, today: Day): EnrollmentStatus {
  if (e.endedOn) return 'ENDED'
  const membership = s.memberships.find((m) => m.id === e.membershipId)!
  // When a membership ends early, everything that was not completed by then ends with it
  return membership.result || membership.endedOn || semesterEnded(e.offering, today) ? 'COMPLETED' : 'ACTIVE'
}

/** 11.6 and 13.7: the enrollments that end with this membership when it ends on `day`, which may be in the past */
export const endingWith = (s: StudentState, membershipId: string, day: Day): EnrollmentState[] =>
  s.enrollments.filter((e) => e.membershipId === membershipId && !e.endedOn
    && e.offering.year.semesterEnd[e.offering.semester] > day)

export const openMain = (s: StudentState) => s.memberships.find((m) => m.kind === 'MAIN' && isOpen(m))
export const latestMain = (s: StudentState): MembershipState | undefined =>
  s.memberships.filter((m) => m.kind === 'MAIN' && !m.mistakeActionId)
    .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime())[0]

// ---- Repeats, left-out subjects, counted study year (Requirement 10) ----

const semesterKey = (o: OfferingState) => `${o.year.startDate} ${o.semester === 'FIRST' ? 1 : 2}`

/** The completed enrollments in this subject from earlier semesters, first one first */
export function earlierEnrollments(s: StudentState, offering: OfferingState, today: Day): EnrollmentState[] {
  return s.enrollments
    .filter((e) => e.offering.subjectId === offering.subjectId
      && semesterKey(e.offering) < semesterKey(offering)
      && enrollmentStatus(s, e, today) === 'COMPLETED')
    .sort((a, b) => semesterKey(a.offering).localeCompare(semesterKey(b.offering)))
}

export type LeftOut = { subjectId: string; subject: string; studyYear: number; classId: string; className: string }

/** Once per subject, from the first class where it was left out */
export function leftOutSubjects(s: StudentState, exceptEnrollmentId?: string): LeftOut[] {
  const taken = new Set(s.enrollments
    .filter((e) => !e.endedOn && e.id !== exceptEnrollmentId).map((e) => e.offering.subjectId))
  const found = new Map<string, LeftOut>()
  const mains = s.memberships
    .filter((m) => m.kind === 'MAIN' && !m.endedOn && !m.mistakeActionId)
    .sort((a, b) => a.class.year.startDate.localeCompare(b.class.year.startDate)
      || a.openedAt.getTime() - b.openedAt.getTime())
  for (const { class: c, resultAt } of mains) {
    for (const { offering: o, addedAt, removedAt } of c.links) {
      if (resultAt && addedAt > resultAt) continue // 10.9: added after the year result
      if (removedAt || taken.has(o.subjectId) || found.has(o.subjectId)) continue
      found.set(o.subjectId, {
        subjectId: o.subjectId, subject: o.subject, studyYear: c.studyYear, classId: c.id, className: c.name,
      })
    }
  }
  return [...found.values()]
}

export type CountedYear = { year: number; source: CountedYearSource }

/** 10.2, then 10.3, then 10.4. Null: admin must choose (10.5) */
export function countedYear(
  s: StudentState, offering: OfferingState,
  via: { classId: string; studyYear: number; kind: MembershipKind }, today: Day, exceptEnrollmentId?: string
): CountedYear | null {
  const first = earlierEnrollments(s, offering, today).find((e) => e.id !== exceptEnrollmentId)
  if (first) return { year: first.countedStudyYear, source: 'REPEAT' }
  // The class of the enrollment itself is the normal case 10.4, not a left-out subject
  const missed = leftOutSubjects(s, exceptEnrollmentId)
    .find((l) => l.subjectId === offering.subjectId && l.classId !== via.classId)
  if (missed) return { year: missed.studyYear, source: 'LEFT_OUT' }
  return via.kind === 'MAIN' ? { year: via.studyYear, source: 'CLASS' } : null
}

// ---- Limit of 3 and other warnings, from the enrollments before and after an action ----

/** W1 (9.2) and W8 (8.6). `added` are the offerings that the action creates or opens again */
export function subjectWarnings(before: OfferingState[], after: OfferingState[], added: OfferingState[]): Warning[] {
  const slot = (o: OfferingState) => `${o.year.id} ${o.semester}`
  const warnings: Warning[] = []
  for (const key of [...new Set(after.map(slot))].sort()) {
    const now = after.filter((o) => slot(o) === key)
    const earlier = before.filter((o) => slot(o) === key).length
    if (now.length > MAX_SUBJECTS_PER_SEMESTER && now.length > earlier) {
      warnings.push({ code: 'W1', params: {
        count: now.length, semester: now[0].semester, subjects: now.map((o) => o.subject).sort(),
      } })
    }
  }
  for (const o of added) {
    if (after.some((x) => x.id !== o.id && x.subjectId === o.subjectId && slot(x) === slot(o))) {
      warnings.push({ code: 'W8', params: { subject: o.subject } })
    }
  }
  return warnings
}

/** 16.12: a first main membership in year 3. A membership that is opened again does not count for itself */
export function needsYear3Recitation(s: StudentState, studyYear: number, reopenedId?: string): boolean {
  return studyYear === 3 && !s.year3Passed && !s.memberships.some((m) =>
    m.kind === 'MAIN' && !m.mistakeActionId && m.id !== reopenedId && m.class.studyYear >= 3)
}

/** Today is always allowed, also before the academic year starts. An earlier day only inside the year. */
export const startDayAllowed = (day: Day, yearStart: Day, today: Day) =>
  day === today || (day < today && day >= yearStart)
