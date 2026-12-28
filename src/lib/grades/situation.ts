import { compareArabic } from '@/lib/arabic'
import type { Day } from '@/lib/academics/calendar'
import { openMain } from '@/lib/academics/rules'
import type { MembershipState, StudentState } from '@/lib/academics/state'
import type { Warning } from '@/lib/academics/warnings'
import { subjectRows } from './averages'
import { subjectGrade, type EnrollmentFact, type SubjectGrade } from './subject'

// Pure. Requirement 10

export type Failed = { fact: EnrollmentFact; grade: SubjectGrade }
/** 10.1: the subjects whose counting grade is not passed, of every study year */
export const failedSubjects = (s: StudentState, facts: EnrollmentFact[], today: Day): Failed[] =>
  subjectRows(s, facts, today).flatMap(({ row }) => (row.counting && !row.counting.grade.passed ? [row.counting] : []))

/**
 * The IDs of the failed subjects that the student is not taking again already (academic-structure 15.15).
 * After a failed grade a newer enrollment may be open: then its grade will count, and nothing is left to repeat
 */
export const subjectsToRepeat = (s: StudentState, facts: EnrollmentFact[], today: Day): Set<string> =>
  new Set(subjectRows(s, facts, today).flatMap(({ row }) =>
    row.counting && !row.counting.grade.passed && row.latest?.id === row.counting.fact.id ? [row.subjectId] : []
  ))

/** Of the student in the academic year of this class, also with other classes (10.1) */
const countingInYear = (facts: EnrollmentFact[], m: MembershipState) =>
  facts.filter((f) => f.offering.yearId === m.class.year.id && !f.endedOn && !f.mistake)

export type MainSituation =
  | { state: 'NOT_YET' }
  /** Only the last condition of 10.1 is missing (10.6) */
  | { state: 'WAITS'; membership: MembershipState; failed: Failed[] }
  | { state: 'PASSED'; membership: MembershipState }
export function mainSituation(s: StudentState, facts: EnrollmentFact[], today: Day): MainSituation {
  const m = openMain(s)
  if (!m) return { state: 'NOT_YET' }
  const inYear = countingInYear(facts, m)
  const second = inYear.some((f) => f.membershipId === m.id && f.offering.semester === 'SECOND') // 10.7
  if (!second || !inYear.every((f) => subjectGrade(f).final)) return { state: 'NOT_YET' }
  const failed = failedSubjects(s, facts, today)
  return failed.length > 0 ? { state: 'WAITS', membership: m, failed } : { state: 'PASSED', membership: m }
}

/** 10.11. Null: no result, because a grade is not final, or nothing is left in the membership */
export function subjectOnlyResult(facts: EnrollmentFact[], membershipId: string): 'PASSED' | 'STAYED' | null {
  const grades = facts.filter((f) => f.membershipId === membershipId && !f.endedOn && !f.mistake).map(subjectGrade)
  if (grades.length === 0 || !grades.every((g) => g.final)) return null
  return grades.every((g) => g.passed) ? 'PASSED' : 'STAYED'
}
export type SubjectOnlyChange = { membershipId: string; from: 'PASSED' | 'STAYED' | null; to: 'PASSED' | 'STAYED' | null }
/** `byHand`: memberships whose result admin recorded. They never change by themselves */
export function subjectOnlyChanges(s: StudentState, facts: EnrollmentFact[], byHand: Set<string>): SubjectOnlyChange[] {
  return s.memberships.flatMap((m) => {
    if (m.kind !== 'SUBJECT_ONLY' || m.mistakeActionId || m.endedOn || byHand.has(m.id)) return []
    const to = subjectOnlyResult(facts, m.id)
    return to === m.result ? [] : [{ membershipId: m.id, from: m.result, to }]
  })
}

/** 10.10: W53 and W54, when admin records or changes the result of this membership by hand */
export function resultByHandWarnings(
  s: StudentState, facts: EnrollmentFact[], m: MembershipState, result: 'PASSED' | 'STAYED', today: Day
): Warning[] {
  const isMain = m.kind === 'MAIN'
  const own = countingInYear(facts, m).filter((f) => isMain || f.membershipId === m.id)
  const open = [...new Set(own.filter((f) => !subjectGrade(f).final).map((f) => f.offering.subject))].sort(compareArabic)
  const warnings: Warning[] = open.length > 0 ? [{ code: 'W53', params: { subjects: open } }] : []
  const graded = isMain ? null : subjectOnlyResult(facts, m.id)
  const differs = isMain ? result === 'STAYED' && failedSubjects(s, facts, today).length === 0 : graded !== null && graded !== result
  if (differs) warnings.push({ code: 'W54', params: {} })
  return warnings
}
