import type { Day } from '@/lib/academics/calendar'
import type { StudentState } from '@/lib/academics/state'
import { fillText, messages } from '@/lib/i18n'
import { studentGrades, type StudentGrades } from './averages'
import { gradeText, hundredths } from './display'
import { add, compare, whole, ZERO, type Fraction } from './fraction'
import { subjectGrade, type EnrollmentFact, type GradedPart, type SubjectGrade } from './subject'

// The only file that turns facts into something for a student (12.3, 14.5). It returns texts, never a fact or a fraction.
// Everything that a student gets, and the question "does a student see this change" (W49), come from studentSubject()

const t = messages.grades
export type StudentPart = { name: string; percentage: string; grade: string | null; note: 'NOT_COUNTED' | 'NOT_SUBMITTED' | null }
export type StudentSubject =
  | { state: 'MOVED' }
  | {
      state: 'FINAL' | 'PARTIAL'
      /** Null: no grade to show yet */
      grade: string | null
      passed: boolean | null
      parts: StudentPart[]
    }
const HUNDRED = whole(100)
export const totalText = (g: Pick<SubjectGrade, 'value' | 'total'>, passMark: number | null) => {
  const grade = gradeText(g.value, g.total, passMark)
  return compare(g.total, HUNDRED) === 0 ? grade : fillText(t.finalOf, { grade, total: hundredths(g.total) })
}
export const partialText = (value: Fraction, of: Fraction) => fillText(t.partial, { sum: gradeText(value, of), total: hundredths(of) })
export const partName = (p: Pick<GradedPart, 'type' | 'exam'>) =>
  p.exam ? p.exam.name ?? messages.exams.type[p.exam.type as 'MIDTERM' | 'FINAL'] : t.activities

/** Null: the student sees nothing of this enrollment (8.10) */
export function studentSubject(e: EnrollmentFact, g = subjectGrade(e)): StudentSubject | null {
  if (e.mistake) return null
  if (e.endedOn && e.transferredTo) return { state: 'MOVED' }
  const left = e.endedOn !== null
  const visible = (p: GradedPart) => {
    if (!p.grade) return false
    if (g.final) return true
    // 8.9: what the student submitted, and the activities. A missing submission of a student who left is not a 0
    return left ? (p.exam ? p.grade.shown && !p.grade.missing : true) : p.grade.shown
  }
  const parts = g.parts
    .filter((p) => g.final || p.type !== 'ADDITIONAL' || p.exam!.published) // A draft is not mentioned (QE 9.7)
    .map((p) => ({ ...p, grade: visible(p) ? p.grade : null }))
  const seen = parts.filter((p) => p.grade && compare(p.percentage, ZERO) > 0)
  const value = seen.reduce((x, p) => add(x, p.worth!), ZERO), of = seen.reduce((x, p) => add(x, p.percentage), ZERO)
  return {
    state: g.final ? 'FINAL' : 'PARTIAL',
    grade: g.final ? totalText(g, e.offering.passMark) : seen.length > 0 ? partialText(value, of) : null,
    passed: g.passed,
    parts: parts.map((p) => ({
      name: partName(p), percentage: hundredths(p.percentage),
      grade: p.grade && compare(p.percentage, ZERO) > 0 ? gradeText(p.worth!, p.percentage) : p.grade ? gradeText(percentOf(p), HUNDRED) : null,
      note: compare(p.percentage, ZERO) === 0 ? 'NOT_COUNTED' : p.grade?.missing ? 'NOT_SUBMITTED' : null,
    })),
  }
}
/** A part with 0% has no worth, so it shows its result out of 100 */
const percentOf = (p: GradedPart): Fraction => {
  const { points, total } = p.grade!
  return { n: points.n * total.d * 100n, d: points.d * total.n }
}

export type StudentPage = {
  overall: string | null; finishedYears: number[]
  years: {
    studyYear: number; grade: string | null; partial: boolean; onlySemester: 'FIRST' | 'SECOND' | null
    semesters: {
      semester: 'FIRST' | 'SECOND'; grade: string | null; counted: number; of: number
      subjects: { subject: string; className: string; repeated: boolean; view: StudentSubject | null; newer: StudentSubject | null; earlier: { className: string; year: Day; view: StudentSubject | null }[] }[]
    }[]
  }[]
}
const average = (x: Fraction | null) => x && gradeText(x, HUNDRED)
/** 12.1 to 12.5 */
export function studentPage(s: StudentState, facts: EnrollmentFact[], today: Day): StudentPage {
  const all: StudentGrades = studentGrades(s, facts, today)
  const attempts = (subjectId: string) => facts.filter((f) => f.offering.subjectId === subjectId && !f.endedOn && !f.mistake).length
  return {
    overall: average(all.overall), finishedYears: all.finishedYears,
    years: all.years.toReversed().map((y) => ({
      studyYear: y.studyYear, grade: average(y.value), partial: !y.finished, onlySemester: y.onlySemester,
      semesters: y.semesters.toReversed().map((x) => ({
        semester: x.semester, grade: average(x.value), counted: x.count, of: x.total,
        subjects: x.subjects.map((r) => {
          const shown = r.counting?.fact ?? r.latest
          return {
            subject: r.subject, className: shown?.className ?? '', repeated: attempts(r.subjectId) > 1, view: shown && studentSubject(shown),
            // A repeat that is not final yet: the old grade counts (9.3), the new one stands beside it
            newer: r.counting && r.latest && r.latest !== r.counting.fact ? studentSubject(r.latest) : null,
            earlier: r.earlier.map((o) => ({ className: o.fact.className, year: o.fact.offering.yearStart, view: studentSubject(o.fact, o.grade) })),
          }
        }),
      })),
    })),
  }
}
