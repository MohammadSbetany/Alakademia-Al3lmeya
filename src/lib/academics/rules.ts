import type { Day } from './calendar'
import type { EnrollmentState, MembershipState, OfferingState, StudentState } from './state'
import type { Warning } from './warnings'

// Pure functions: the pages, the previews and the operations use the same rules.

export const MAX_SUBJECTS_PER_SEMESTER = 3

// ---- Status: calculated, never stored ----

export type MembershipStatus = 'MISTAKE' | 'PASSED' | 'STAYED' | 'LEFT' | 'CURRENT'

export function membershipStatus(
  m: Pick<MembershipState, 'mistakeActionId' | 'result' | 'endedOn'>
): MembershipStatus {
  if (m.mistakeActionId) return 'MISTAKE'
  if (m.result) return m.result
  return m.endedOn ? 'LEFT' : 'CURRENT'
}

export const isOpen = (m: MembershipState) => membershipStatus(m) === 'CURRENT'

/** The last day still belongs to the semester */
export const semesterEnded = (o: OfferingState, today: Day) => today > o.year.semesterEnd[o.semester]

export type EnrollmentStatus = 'ENDED' | 'COMPLETED' | 'ACTIVE'

export function enrollmentStatus(s: StudentState, e: EnrollmentState, today: Day): EnrollmentStatus {
  if (e.endedOn) return 'ENDED'
  const membership = s.memberships.find((m) => m.id === e.membershipId)!
  // When a membership ends early, everything that was not completed by then ends with it
  const finished = membership.result || membership.endedOn || semesterEnded(e.offering, today)
  return finished ? 'COMPLETED' : 'ACTIVE'
}

/**
 * The enrollments that end with this membership when it ends on `day`, which may be in the past (11.6, 13.7).
 * The others were completed by then. A student who leaves on the last day has completed the semester.
 */
export const endingWith = (s: StudentState, membershipId: string, day: Day): EnrollmentState[] =>
  s.enrollments.filter(
    (e) =>
      e.membershipId === membershipId && !e.endedOn && e.offering.year.semesterEnd[e.offering.semester] > day
  )

const latest = (memberships: MembershipState[]): MembershipState | undefined =>
  memberships.toSorted((a, b) => b.openedAt.getTime() - a.openedAt.getTime())[0]

export const openMain = (s: StudentState) => s.memberships.find((m) => m.kind === 'MAIN' && isOpen(m))

/** The main membership that was opened last. A mistake never counts (12.12) */
export const latestMain = (s: StudentState) =>
  latest(s.memberships.filter((m) => m.kind === 'MAIN' && !m.mistakeActionId))

/**
 * The one label that the student sees for a class (17.2): of an open membership, or else of the latest one.
 * Null: the student was never in this class, or only by mistake, and must not see it.
 */
export function classLabel(s: StudentState, classId: string): Exclude<MembershipStatus, 'MISTAKE'> | null {
  const all = s.memberships.filter((m) => m.class.id === classId && !m.mistakeActionId)
  const shown = all.find(isOpen) ?? latest(all)
  return shown ? (membershipStatus(shown) as Exclude<MembershipStatus, 'MISTAKE'>) : null
}

// ---- Warnings, from the enrollments before and after an action ----

/**
 * W1 (9.2) and W8 (8.6). `before` and `after` are the offerings of all enrollments that did not end early,
 * and `added` the ones that the action creates, opens again or moves to another semester.
 */
export function subjectWarnings(
  before: OfferingState[],
  after: OfferingState[],
  added: OfferingState[]
): Warning[] {
  const semesterOf = (o: OfferingState) => `${o.year.id} ${o.semester}`
  const warnings: Warning[] = []
  for (const key of [...new Set(after.map(semesterOf))].sort()) {
    const now = after.filter((o) => semesterOf(o) === key)
    const earlier = before.filter((o) => semesterOf(o) === key).length
    if (now.length > MAX_SUBJECTS_PER_SEMESTER && now.length > earlier) {
      const subjects = now.map((o) => o.subject).sort()
      warnings.push({ code: 'W1', params: { count: now.length, semester: now[0].semester, subjects } })
    }
  }
  const twice = added.filter((o) =>
    after.some((x) => x.id !== o.id && x.subjectId === o.subjectId && semesterOf(x) === semesterOf(o))
  )
  // Once per subject and semester, also when both offerings are new
  for (const o of new Map(twice.map((o) => [`${semesterOf(o)} ${o.subjectId}`, o])).values()) {
    warnings.push({ code: 'W8', params: { subject: o.subject } })
  }
  return warnings
}

/**
 * W11 (16.12): a first main membership in study year 3 without the recitation.
 * A membership that is opened again (`reopenedId`) does not count as an earlier one.
 */
export const needsYear3Recitation = (s: StudentState, studyYear: number, reopenedId?: string): boolean =>
  studyYear === 3 &&
  !s.year3Passed &&
  !s.memberships.some(
    (m) => m.kind === 'MAIN' && !m.mistakeActionId && m.id !== reopenedId && m.class.studyYear >= 3
  )

/** Today is always allowed, also before the academic year starts. An earlier day only inside the year. */
export const startDayAllowed = (day: Day, yearStart: Day, today: Day): boolean =>
  day === today || (day < today && day >= yearStart)
