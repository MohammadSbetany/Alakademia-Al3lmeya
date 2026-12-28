import type { CountedYearSource, MembershipKind, Semester } from '@/generated/prisma/client'
import { compareArabic } from '@/lib/arabic'
import type { MessageKey } from '@/lib/i18n'
import { dayBefore, type Day } from './calendar'
import type {
  ClassState, EnrollmentState, MembershipState, OfferingState, StudentState, StudyYear, YearDates,
} from './state'
import type { Warning } from './warnings'

// Pure functions: the pages, the previews and the operations use the same rules.

export const MAX_SUBJECTS_PER_SEMESTER = 3

// ---- Academic years (Requirement 2) ----

/** For example "2026-2027" (2.4) */
export const yearName = (y: Pick<YearDates, 'startDate' | 'endDate'>): string =>
  `${y.startDate.slice(0, 4)}-${y.endDate.slice(0, 4)}`

/**
 * What the form for a new year fills in: September 1 to June 30 (2.1). It follows the latest year, or without
 * one it is the year that contains today or starts next. Admin enters the two dates in the middle (2.3).
 */
export function newYearDates(
  existing: Pick<YearDates, 'endDate'>[],
  today: Day
): Pick<YearDates, 'startDate' | 'endDate' | 'semester1Start' | 'semester2End'> {
  const last = existing.map((y) => y.endDate).sort().at(-1)
  const [from, day] = [last ?? today, (last ?? today).slice(5)]
  let start = Number(from.slice(0, 4))
  if (last && day >= '09-01') start += 1
  if (!last && day <= '06-30') start -= 1
  const [startDate, endDate] = [`${start}-09-01`, `${start + 1}-06-30`]
  return { startDate, endDate, semester1Start: startDate, semester2End: endDate }
}

/** 2.6 to 2.8. Null: the dates fit together */
export function yearDatesError(d: YearDates): { error: MessageKey; field: keyof YearDates } | null {
  if (d.endDate <= d.startDate) return { error: 'academics.endBeforeStart', field: 'endDate' }
  if (d.semester1End <= d.semester1Start) return { error: 'academics.endBeforeStart', field: 'semester1End' }
  if (d.semester2End <= d.semester2Start) return { error: 'academics.endBeforeStart', field: 'semester2End' }
  const inSemesters = ['semester1Start', 'semester1End', 'semester2Start', 'semester2End'] as const
  const outside = inSemesters.find((field) => d[field] < d.startDate || d[field] > d.endDate)
  if (outside) return { error: 'academics.semesterOutsideYear', field: outside }
  if (d.semester2Start <= d.semester1End) return { error: 'academics.semestersOverlap', field: 'semester2Start' }
  return null
}

/** The semesters whose period changes. The start and end of the year itself concern both (2.10) */
export function changedSemesters(before: YearDates, after: YearDates): Semester[] {
  const differ = (...fields: (keyof YearDates)[]) => fields.some((field) => before[field] !== after[field])
  if (differ('startDate', 'endDate')) return ['FIRST', 'SECOND']
  const changed: Semester[] = []
  if (differ('semester1Start', 'semester1End')) changed.push('FIRST')
  if (differ('semester2Start', 'semester2End')) changed.push('SECOND')
  return changed
}

// ---- Classes ----

/**
 * W2, W3 and W4 (5.3, 5.5, 5.13) for a class that has the offerings `existing` and gets `added`.
 * W3 is once per subject, also when both semesters are new.
 */
export function classSubjectWarnings(existing: OfferingState[], added: OfferingState[], today: Day): Warning[] {
  const all = [...existing, ...added]
  const warnings: Warning[] = []
  for (const semester of ['FIRST', 'SECOND'] as const) {
    const count = all.filter((o) => o.semester === semester).length
    const grows = added.some((o) => o.semester === semester)
    if (grows && count > MAX_SUBJECTS_PER_SEMESTER) warnings.push({ code: 'W2', params: { count, semester } })
  }
  for (const subjectId of new Set(added.map((o) => o.subjectId))) {
    const same = all.filter((o) => o.subjectId === subjectId)
    if (new Set(same.map((o) => o.semester)).size > 1) {
      warnings.push({ code: 'W3', params: { subject: same[0].subject } })
    }
  }
  for (const o of added) {
    if (semesterEnded(o, today)) warnings.push({ code: 'W4', params: { subject: o.subject } })
  }
  return warnings
}

/**
 * 15.3: the next study year, in a later academic year. When one of the two classes changes later,
 * a next class that does not fit any more counts as not set.
 */
export const fitsAsNextClass = (
  c: Pick<ClassState, 'studyYear' | 'year'>,
  next: Pick<ClassState, 'studyYear' | 'year'>
): boolean => next.studyYear === c.studyYear + 1 && next.year.startDate > c.year.startDate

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

/** 8.11: single subjects get a result by admin when all of them are completed */
export function canHaveResult(s: StudentState, m: MembershipState, today: Day): boolean {
  if (m.mistakeActionId) return false
  if (m.kind === 'MAIN') return true
  const statuses = s.enrollments.filter((e) => e.membershipId === m.id).map((e) => enrollmentStatus(s, e, today))
  return statuses.includes('COMPLETED') && !statuses.includes('ACTIVE')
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

/** The offerings that count for the student in 9.1 */
export const countingOfferings = (s: StudentState): OfferingState[] =>
  s.enrollments.filter((e) => !e.endedOn).map((e) => e.offering)

/** The class has this subject now. One that was removed can come back */
export const hasOffering = (c: ClassState, offeringId: string): boolean =>
  c.links.some((link) => !link.removedAt && link.offering.id === offeringId)

/** The study year of an enrollment that goes on with another class (13.3) */
export const yearWithClass = (e: EnrollmentState, c: ClassState): StudyYear =>
  e.countedYearSource === 'CLASS' ? c.studyYear : e.countedStudyYear

/**
 * 8.10: a subject-only membership ends together with its last enrollment. A completed one keeps it open. Also with a
 * result: when that is withdrawn, the membership may not open without a subject.
 */
export const endsWithItsLast = (s: StudentState, m: MembershipState, ending: EnrollmentState[]): boolean =>
  m.kind === 'SUBJECT_ONLY' &&
  !m.endedOn &&
  !m.mistakeActionId &&
  !s.enrollments.some((e) => e.membershipId === m.id && !e.endedOn && !ending.includes(e))

const latest = (memberships: MembershipState[]): MembershipState | undefined =>
  memberships.toSorted((a, b) => b.openedAt.getTime() - a.openedAt.getTime())[0]

export const openMain = (s: StudentState) => s.memberships.find((m) => m.kind === 'MAIN' && isOpen(m))

/** The main membership that was opened last. A mistake never counts (12.12) */
export const latestMain = (s: StudentState) =>
  latest(s.memberships.filter((m) => m.kind === 'MAIN' && !m.mistakeActionId))

/**
 * The one membership that the student sees for a class (17.2): the open one, or else the latest one.
 * Undefined: the student was never in this class, or only by mistake, and must not see it.
 */
export function shownMembership(s: StudentState, classId: string): MembershipState | undefined {
  const all = s.memberships.filter((m) => m.class.id === classId && !m.mistakeActionId)
  return all.find(isOpen) ?? latest(all)
}

export type ClassLabel = Exclude<MembershipStatus, 'MISTAKE'>

/** The one label of a class (17.1). Null as above */
export function classLabel(s: StudentState, classId: string): ClassLabel | null {
  const shown = shownMembership(s, classId)
  return shown ? (membershipStatus(shown) as ClassLabel) : null
}

// ---- Repeats, subjects left out, counted study year (Requirement 10) ----

/** Two of them compare correctly as text */
const semesterKey = (o: OfferingState) => `${o.year.startDate} ${o.semester === 'FIRST' ? 1 : 2}`

/** The completed enrollments in this subject from earlier semesters, first one first. With one, it is a repeat */
export const earlierEnrollments = (s: StudentState, offering: OfferingState, today: Day): EnrollmentState[] =>
  s.enrollments
    .filter(
      (e) =>
        e.offering.subjectId === offering.subjectId &&
        semesterKey(e.offering) < semesterKey(offering) &&
        enrollmentStatus(s, e, today) === 'COMPLETED'
    )
    .sort((a, b) => semesterKey(a.offering).localeCompare(semesterKey(b.offering)))

export type LeftOut = {
  subjectId: string
  subject: string
  studyYear: StudyYear
  semester: Semester
  classId: string
  className: string
}

/**
 * Subjects of a main class that the student has not taken in any class (10.8, 10.9).
 * Once per subject, from the first class where it was left out.
 */
export function leftOutSubjects(s: StudentState, exceptEnrollmentId?: string): LeftOut[] {
  const taken = new Set(
    s.enrollments.filter((e) => !e.endedOn && e.id !== exceptEnrollmentId).map((e) => e.offering.subjectId)
  )
  const found = new Map<string, LeftOut>()
  const mains = s.memberships
    .filter((m) => m.kind === 'MAIN' && !m.endedOn && !m.mistakeActionId)
    .sort(
      (a, b) =>
        a.class.year.startDate.localeCompare(b.class.year.startDate) ||
        a.openedAt.getTime() - b.openedAt.getTime()
    )
  for (const { class: c, resultAt } of mains) {
    for (const { offering, addedAt, removedAt } of c.links) {
      const { subjectId, subject, semester } = offering
      if (removedAt || taken.has(subjectId) || found.has(subjectId)) continue
      if (resultAt && addedAt > resultAt) continue // Added after the year result
      found.set(subjectId, { subjectId, subject, studyYear: c.studyYear, semester, classId: c.id, className: c.name })
    }
  }
  return [...found.values()]
}

export type CountedYear = { year: StudyYear; source: CountedYearSource }

/**
 * The study year that an enrollment counts for: 10.2, then 10.3, then 10.4. Null: admin must choose (10.5).
 * `exceptEnrollmentId` is the enrollment itself, when it exists already.
 */
export function countedYear(
  s: StudentState,
  offering: OfferingState,
  via: { classId: string; studyYear: StudyYear; kind: MembershipKind },
  today: Day,
  exceptEnrollmentId?: string
): CountedYear | null {
  const first = earlierEnrollments(s, offering, today).find((e) => e.id !== exceptEnrollmentId)
  if (first) return { year: first.countedStudyYear, source: 'REPEAT' }

  const main = via.kind === 'MAIN'
  const missed = leftOutSubjects(s, exceptEnrollmentId).find((l) => l.subjectId === offering.subjectId)
  // A subject of the main class itself is the normal case, not a subject left out
  if (missed && !(main && missed.classId === via.classId)) return { year: missed.studyYear, source: 'LEFT_OUT' }
  return main ? { year: via.studyYear, source: 'CLASS' } : null
}

/** What admin chose for a single subject (10.5, 10.6), or without a choice the year of the rule */
export function chooseYear(
  rule: CountedYear | null,
  choice?: StudyYear
): (CountedYear & { warnings: Warning[] }) | { error: MessageKey } {
  if (rule && (choice ?? rule.year) === rule.year) return { ...rule, warnings: [] }
  if (!choice) return { error: 'academics.studyYearRequired' }
  const warnings: Warning[] = rule ? [{ code: 'W18', params: { studyYear: rule.year } }] : []
  return { year: choice, source: 'ADMIN', warnings }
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
      const subjects = now.map((o) => o.subject).sort(compareArabic)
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

type Period = Pick<MembershipState, 'class' | 'startedOn' | 'endedOn' | 'endKind'>

/**
 * The days on which the student is on the attendance lists of the class. A year result ends no enrollment, and the
 * lectures of a class are in its academic year.
 */
function daysOf({ class: { year }, startedOn, endedOn, endKind }: Period): { from: Day; to: Day } {
  const last = endedOn && endKind === 'TRANSFERRED' ? dayBefore(endedOn) : endedOn
  const yearEnd = year.semesterEnd.SECOND
  return {
    from: startedOn > year.startDate ? startedOn : year.startDate,
    to: last && last < yearEnd ? last : yearEnd,
  }
}

/**
 * W55 (7.18): the main membership `m`, as it is after the action, has days on which the student is in another main
 * class of `others`. Leaving one class and joining the other on the same day is no overlap.
 */
export function overlapWarnings(m: Period, others: MembershipState[]): Warning[] {
  return others
    .filter((other) => other.kind === 'MAIN' && !other.mistakeActionId && other.class.id !== m.class.id)
    .flatMap((other): Warning[] => {
      const [a, b] = [daysOf(m), daysOf(other)]
      const from = a.from > b.from ? a.from : b.from
      const to = a.to < b.to ? a.to : b.to
      if (from > to || from === m.endedOn || from === other.endedOn) return []
      return [{ code: 'W55', params: { class: other.class.name, from, to } }]
    })
}
