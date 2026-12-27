import { gradeText, hundredths } from './display'
import { compare, ZERO, type Fraction } from './fraction'
import { partName, partialText, totalText } from './student-view'
import { isReady, subjectGrade, type EnrollmentFact, type GradedPart, type Source } from './subject'

// The rows of an offering for a teacher and for admin (Requirement 13). A teacher never gets what 13.3 excludes, not even as a hidden field

export type TeacherPart = { key: string; name: string; percentage: string; grade: string | null; moved: boolean; notSubmitted: boolean; notCounted: boolean }
export type TeacherRow = { enrollmentId: string; studentId: string; grade: string | null; passed: boolean | null; released: boolean; parts: TeacherPart[] }

const part = (p: GradedPart, grade: GradedPart['grade']): TeacherPart => ({
  key: p.key, name: partName(p), percentage: hundredths(p.percentage),
  grade: !grade ? null : compare(p.percentage, ZERO) > 0 ? gradeText(p.worth!, p.percentage) : null,
  moved: grade?.source === 'MOVED', notSubmitted: grade?.missing ?? false, notCounted: compare(p.percentage, ZERO) === 0,
})
/**
 * 13.2: exam grades after the release of their results, activities at once. An admin grade of an exam without released results
 * is hidden from a teacher until the grade is final: the source would show who entered it (13.3)
 */
export function teacherRow(e: EnrollmentFact): TeacherRow {
  const g = subjectGrade(e)
  const parts = g.parts.map((p) => ({ ...p, grade: p.grade && (g.final || !p.exam || p.grade.shown) ? p.grade : null }))
  const seen = parts.filter((p) => p.grade && compare(p.percentage, ZERO) > 0)
  const add = (pick: (p: GradedPart) => Fraction) => seen.map(pick).reduce((a, b) => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d }), ZERO)
  return {
    enrollmentId: e.id, studentId: e.studentId, passed: g.passed, released: g.final,
    grade: g.final ? totalText(g, e.offering.passMark) : seen.length > 0 ? partialText(add((p) => p.worth!), add((p) => p.percentage)) : null,
    parts: parts.map((p) => part(p, p.grade)),
  }
}
export type AdminRow = Omit<TeacherRow, 'parts'> & {
  state: 'FINAL' | 'READY' | 'NOT_READY' | 'ENDED' | 'MISTAKE'
  parts: (TeacherPart & { source: Source | null; movedFrom: string | null; entry: number })[]
}
export function adminRow(e: EnrollmentFact): AdminRow {
  const g = subjectGrade(e)
  return {
    enrollmentId: e.id, studentId: e.studentId, passed: g.passed, released: g.final,
    state: e.mistake ? 'MISTAKE' : e.endedOn ? 'ENDED' : g.final ? 'FINAL' : isReady(e, g) ? 'READY' : 'NOT_READY',
    grade: g.final ? totalText(g, e.offering.passMark) : compare(g.of, ZERO) > 0 ? partialText(g.value, g.of) : null,
    parts: g.parts.map((p) => ({ ...part(p, p.grade), source: p.grade?.source ?? null, movedFrom: p.grade?.source === 'MOVED' ? e.transferredFrom?.className ?? null : null, entry: e.entered.get(p.key)?.number ?? 0 })),
  }
}
