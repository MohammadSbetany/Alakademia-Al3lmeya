import type { EndKind, ExamType, Semester } from '@/generated/prisma/enums'
import type { Day } from '@/lib/academics/calendar'
import { compare, equal, over, sum, times, whole, ZERO, type Fraction } from './fraction'

// Pure. The grade of one enrollment (Requirements 3 to 5, 7.5 and 8), from the facts that grade-facts.ts loads

export type ExamFact = {
  id: string; type: ExamType; name: string | null; percentage: Fraction
  published: boolean; released: boolean
  /** The day in Hebron on which it ends or ended */
  endDay: Day | null
}
export type OfferingFact = {
  id: string; subjectId: string; subject: string; semester: Semester; yearId: string
  /** For example "2026-2027" */
  yearName: string; yearStart: Day; semesterEnd: Day; passMark: number
  activities: Fraction
  /** Midterm, final, additional ones. Not cancelled ones and never a demo exam */
  exams: ExamFact[]
}
/** From exam-taking: the attempt that counts */
export type ResultFact = { kind: 'RESULT' | 'NO_SUBMISSION' | 'RUNNING'; attemptId: string | null; points: Fraction | null; total: Fraction; visible: boolean }
export type Entered = { value: Fraction | null; outOf: Fraction; savedAt: Date; savedById: string; number: number }
export type Decision = { kind: 'USED' | 'KEPT'; attemptId: string | null; movedFromId: string | null; points: Fraction; total: Fraction; number: number }
export type EnrollmentFact = {
  id: string; studentId: string; offering: OfferingFact; membershipId: string; classId: string; className: string
  startedOn: Day; endedOn: Day | null; endKind: EndKind | null; mistake: boolean; createdAt: Date
  transferredFrom: EnrollmentFact | null
  /** It ended with a transfer that took its grades along, and that was not undone */
  transferredTo: boolean
  /** By the ID of the exam. The activities: ACTIVITIES */
  entered: Map<string, Entered>
  used: Map<string, Decision>; kept: Map<string, Decision>
  results: Map<string, ResultFact>
  /** The exams in which the student has a makeup exam that has not ended */
  openMakeups: string[]
  releasedAt: Date | null
}
export const ACTIVITIES = 'activities'

export type Source = 'ADMIN' | 'RESULT' | 'ACTIVITIES' | 'MOVED' | 'ZERO'
export type PartGrade = {
  source: Source; points: Fraction; total: Fraction; attemptId: string | null; movedFromId: string | null
  /** Nothing was submitted, here or in the old class (3.1 order 4, 8.2, 12.4) */
  missing: boolean
  /** 12.3: a student may see it before the release of the subject grade */
  shown: boolean
}
/** An exam, or the activities */
export type Part = { key: string; type: ExamType | typeof ACTIVITIES; percentage: Fraction; exam: ExamFact | null }

export const partsOf = (o: OfferingFact): Part[] => [
  ...o.exams.map((exam): Part => ({ key: exam.id, type: exam.type, percentage: exam.percentage, exam })),
  { key: ACTIVITIES, type: ACTIVITIES, percentage: o.activities, exam: null },
]
export const counts = (p: Part) => compare(p.percentage, ZERO) > 0

function own(e: EnrollmentFact, part: Part): PartGrade | null {
  const entered = e.entered.get(part.key)
  if (!entered?.value) return null
  const visible = part.exam ? part.exam.released && e.results.get(part.key)?.visible !== false : false
  return {
    source: part.exam ? 'ADMIN' : 'ACTIVITIES', points: entered.value, total: entered.outOf,
    attemptId: null, movedFromId: null, missing: false, shown: visible,
  }
}

/** Orders 2 to 5 of 3.1. `of`: what counts in the old class of a transfer */
export function resultNow(e: EnrollmentFact, part: Part, of = gradeInUse): PartGrade | null {
  const r = part.exam ? e.results.get(part.key) : undefined
  const usable = r !== undefined && r.visible && compare(r.total, ZERO) > 0 // 5.1: without points there is no grade
  if (usable && r.kind === 'RESULT') {
    return { source: 'RESULT', points: r.points!, total: r.total, attemptId: r.attemptId, movedFromId: null, missing: false, shown: true }
  }
  const moved = movedGrade(e, part, of)
  if (moved) return moved
  const endDay = part.exam?.endDay
  if (movedIsAwaited(e, part)) return null
  if (usable && r.kind === 'NO_SUBMISSION' && endDay && e.startedOn <= endDay && !(e.endedOn && e.endedOn < endDay)) {
    return { source: 'ZERO', points: ZERO, total: r.total, attemptId: null, movedFromId: null, missing: true, shown: true }
  }
  return null
}

/** Requirement 8.1 to 8.4 */
export function movedGrade(e: EnrollmentFact, part: Part, of = gradeInUse): PartGrade | null {
  const old = e.transferredFrom
  if (!old || old.mistake || part.type === 'ADDITIONAL') return null
  const oldPart = partsOf(old.offering).find((p) => p.type === part.type)
  const grade = oldPart && of(old, oldPart)
  if (!grade) return null
  if (grade.missing && !(part.exam?.endDay && part.exam.endDay < e.startedOn)) return null // 8.2
  return { ...grade, source: 'MOVED', attemptId: null, movedFromId: old.id }
}

/** 8.1: the student submitted this exam in the old class, or still can, and the result is not out yet. So a 0 here would be wrong */
export function movedIsAwaited(e: EnrollmentFact, part: Part): boolean {
  const old = e.transferredFrom
  if (!old || old.mistake || part.type === 'ADDITIONAL') return false
  const oldPart = partsOf(old.offering).find((p) => p.type === part.type)
  if (!oldPart) return false
  const r = old.results.get(oldPart.key)
  const isHidden = r?.kind === 'RUNNING' || (r?.kind === 'RESULT' && !r.visible)
  return isHidden || old.openMakeups.includes(oldPart.key) || movedIsAwaited(old, oldPart)
}

/** 3.1. While the release is open, an exam counts with the points that were written down (3.7) */
export function gradeInUse(e: EnrollmentFact, part: Part): PartGrade | null {
  const entered = own(e, part)
  if (entered) return entered
  const used = e.releasedAt && part.exam ? e.used.get(part.key) : undefined
  if (!used || !counts(part)) return resultNow(e, part)
  const { attemptId, movedFromId, points, total } = used
  return {
    source: movedFromId ? 'MOVED' : attemptId ? 'RESULT' : 'ZERO', points, total, attemptId, movedFromId,
    missing: !attemptId && !movedFromId, shown: e.results.get(part.key)?.visible ?? false,
  }
}

/**
 * What a student or teacher sees of an exam before the release of the subject grade. A hidden admin grade must leave no sign
 * (12.3, 14.5), so what would be there without it stays: a grade from the old class does not disappear
 */
export function shownGrade(e: EnrollmentFact, part: Part): PartGrade | null {
  const grade = gradeInUse(e, part)
  if (!grade || grade.shown) return grade
  const without = resultNow(e, part, shownGrade)
  return without?.shown ? without : null
}

/** 5.1 and 5.2 */
export const worth = (g: Pick<PartGrade, 'points' | 'total'>, percentage: Fraction) => times(over(g.points, g.total), percentage)

export type GradedPart = Part & { grade: PartGrade | null; worth: Fraction | null }
export type SubjectGrade = {
  /** All parts, also those with 0% */
  parts: GradedPart[]
  /** Of all parts that count */
  total: Fraction
  /** Of the parts that have a grade */
  value: Fraction; of: Fraction
  missing: GradedPart[]
  complete: boolean; final: boolean
  /** Only of a final grade (5.4, 5.7) */
  passed: boolean | null
}
export function subjectGrade(e: EnrollmentFact): SubjectGrade {
  const parts = partsOf(e.offering).map((p) => {
    const grade = gradeInUse(e, p)
    return { ...p, grade, worth: grade && worth(grade, p.percentage) }
  })
  const counting = parts.filter(counts), graded = counting.filter((p) => p.grade)
  const value = sum(graded.map((p) => p.worth!))
  const complete = counting.length > 0 && graded.length === counting.length
  const final = complete && e.releasedAt !== null && !e.endedOn && !e.mistake
  return {
    parts, total: sum(counting.map((p) => p.percentage)), value, of: sum(graded.map((p) => p.percentage)),
    missing: counting.filter((p) => !p.grade), complete, final,
    passed: final ? compare(value, whole(e.offering.passMark)) >= 0 : null,
  }
}
export const isReady = (e: EnrollmentFact, g = subjectGrade(e)) => g.complete && !e.releasedAt && !e.endedOn && !e.mistake

/** The grades of an old class still count in the new one (8.1), so its results still need a decision */
export const countsNowhere = (e: EnrollmentFact) => e.mistake || (e.endedOn !== null && !e.transferredTo)
/** 7.5: a result that arrived or changed beside an admin grade or a final grade, and that admin has not decided about */
export type PendingResult = { enrollment: EnrollmentFact; part: Part; inUse: PartGrade | null; result: PartGrade }
export function pendingResults(e: EnrollmentFact): PendingResult[] {
  if (countsNowhere(e)) return []
  return partsOf(e.offering).flatMap((part) => {
    if (!part.exam || (e.endedOn && part.type === 'ADDITIONAL')) return [] // 8.3
    const admin = own(e, part), result = resultNow(e, part)
    if (!result || (!admin && (!e.releasedAt || !counts(part)))) return []
    if (admin ? result.missing : samePoints(e.used.get(part.key), result)) return []
    if (samePoints(e.kept.get(part.key), result)) return []
    return [{ enrollment: e, part, inUse: gradeInUse(e, part), result }]
  })
}
export const samePoints = (a: Pick<PartGrade, 'points' | 'total' | 'attemptId' | 'movedFromId'> | undefined, b: typeof a) =>
  !!a && !!b && a.attemptId === b.attemptId && a.movedFromId === b.movedFromId && equal(a.points, b.points) && equal(a.total, b.total)

