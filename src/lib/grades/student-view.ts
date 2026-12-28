import type { RecitationResult, Semester } from '@/generated/prisma/enums'
import type { Day } from '@/lib/academics/calendar'
import type { StudentState } from '@/lib/academics/state'
import { fillText, leftToRight, messages } from '@/lib/i18n'
import { newestFirst, studentGrades } from './averages'
import { gradeText, hundredths } from './display'
import { compare, sum, whole, ZERO, type Fraction } from './fraction'
import { shownGrade, subjectGrade, worth, type EnrollmentFact, type GradedPart, type SubjectGrade } from './subject'

// The only file that turns facts into something for a student (12.3, 14.5). It returns texts, never a fact, a fraction or an ID.
// Everything that a student gets, and the question "does a student see this change" (W49), come from studentSubject()

const texts = messages.grades
const HUNDRED = whole(100)
const counts = (p: Pick<GradedPart, 'percentage'>) => compare(p.percentage, ZERO) > 0

// ---- Texts, also for staff ----

/** 5.5: "72.5 of 90" (in Arabic) when the percentages do not total 100 */
export function totalText(g: Pick<SubjectGrade, 'value' | 'total'>, passMark: number): string {
  const grade = gradeText(g.value, g.total, passMark)
  return compare(g.total, HUNDRED) === 0 ? grade : fillText(texts.finalOf, { grade, total: hundredths(g.total) })
}
/** 5.7, of the parts whose grade the reader may see. Null: there is none */
export function partialText(parts: GradedPart[]): string | null {
  const seen = parts.filter((p) => p.grade && counts(p))
  if (seen.length === 0) return null
  const of = sum(seen.map((p) => p.percentage))
  return fillText(texts.partial, { sum: gradeText(sum(seen.map((p) => p.worth!)), of), total: hundredths(of) })
}
export const partName = ({ exam }: Pick<GradedPart, 'exam'>): string =>
  exam ? exam.name ?? messages.exams.type[exam.type] : texts.activities
/** Out of the percentage. A part with 0% shows its result out of 100 (design 11.1) */
export function partText({ grade, percentage }: Pick<GradedPart, 'grade' | 'percentage'>): string | null {
  if (!grade) return null
  const max = counts({ percentage }) ? percentage : HUNDRED
  return gradeText(worth(grade, max), max)
}

/** An exam with the grade that a student or teacher may see before the release of the subject grade */
export function withShownGrade(e: EnrollmentFact, p: GradedPart): GradedPart {
  const grade = shownGrade(e, p)
  return { ...p, grade, worth: grade && worth(grade, p.percentage) }
}
const without = (p: GradedPart): GradedPart => ({ ...p, grade: null, worth: null })

// ---- The student ----

export type StudentPart = { name: string; percentage: string; grade: string | null; notCounted: boolean; notSubmitted: boolean }
export type StudentSubject =
  | { state: 'MOVED' }
  | {
      state: 'FINAL' | 'PARTIAL'
      /** Null: no grade to show yet */
      grade: string | null
      passed: boolean | null
      parts: StudentPart[]
    }

/** An exam that ended after the student left, and that the student did not take. It is no own exam (exam-taking 1.2) */
const isLater = (e: EnrollmentFact, { exam, grade }: GradedPart) =>
  e.endedOn !== null && !grade && e.results.get(exam!.id)?.kind === 'NO_SUBMISSION' && !(exam!.endDay && exam!.endDay <= e.endedOn)

/** Null: the student sees nothing of this enrollment (8.10) */
export function studentSubject(e: EnrollmentFact, g = subjectGrade(e)): StudentSubject | null {
  if (e.mistake) return null
  if (e.endedOn && e.transferredTo) return { state: 'MOVED' }
  const seen = (p: GradedPart): GradedPart => {
    if (g.final) return p
    if (!p.exam) return e.endedOn ? p : without(p) // 8.9
    const shown = withShownGrade(e, p)
    // 8.9: only what the student submitted. A missing submission of a student who left is not shown as 0
    return e.endedOn && shown.grade?.missing ? without(p) : shown
  }
  const parts = g.parts.map(seen)
    // A draft is not mentioned (QE 9.7), unless it is a part of the final grade
    .filter((p) => p.type !== 'ADDITIONAL' || (p.exam!.published && !isLater(e, p)) || (g.final && counts(p)))
  return {
    state: g.final ? 'FINAL' : 'PARTIAL',
    grade: g.final ? totalText(g, e.offering.passMark) : partialText(parts),
    passed: g.passed,
    parts: parts.map((p) => ({
      name: partName(p), percentage: hundredths(p.percentage), grade: partText(p),
      notCounted: !counts(p), notSubmitted: p.grade?.missing ?? false,
    })),
  }
}

export type SubjectOnPage = {
  subject: string
  /** Null: the student did not take the subject yet */
  className: string | null
  /** The shown grade is of a repeat */
  repeated: boolean
  view: StudentSubject | null
  /** A repeat without a final grade. The older grade still counts (9.3), so `view` has that one */
  newer: { className: string; view: StudentSubject | null } | null
  earlier: { className: string; year: string; view: StudentSubject | null }[]
}
export type StudentPage = {
  overall: string | null
  /** The study years in `overall` */
  finishedYears: number[]
  years: {
    studyYear: number; grade: string | null; partial: boolean; onlySemester: Semester | null
    semesters: { semester: Semester; grade: string | null; counted: number; of: number; subjects: SubjectOnPage[] }[]
  }[]
}
const averageText = (x: Fraction | null) => x && gradeText(x, HUNDRED)

/** 12.1 to 12.5, newest first */
export function studentPage(s: StudentState, facts: EnrollmentFact[], today: Day): StudentPage {
  const { overall, finishedYears, years } = studentGrades(s, facts, today)
  const isRepeat = (e: EnrollmentFact) =>
    facts.some((f) => f.id !== e.id && f.offering.subjectId === e.offering.subjectId && !f.endedOn && !f.mistake && newestFirst(e, f) < 0)
  return {
    overall: averageText(overall), finishedYears,
    years: years.toReversed().map((y) => ({
      studyYear: y.studyYear, grade: averageText(y.value), partial: !y.finished, onlySemester: y.onlySemester,
      semesters: y.semesters.toReversed().map((x) => ({
        semester: x.semester, grade: averageText(x.value), counted: x.count, of: x.total,
        subjects: x.subjects.map(({ subject, counting, latest, earlier }): SubjectOnPage => {
          const shown = counting?.fact ?? latest
          return {
            subject, className: shown?.className ?? null, repeated: shown !== null && isRepeat(shown), view: shown && studentSubject(shown),
            newer: counting && latest && latest !== counting.fact ? { className: latest.className, view: studentSubject(latest) } : null,
            earlier: earlier.map(({ fact, grade }) => ({
              className: fact.className, year: fact.offering.yearName, view: studentSubject(fact, grade),
            })),
          }
        }),
      })),
    })),
  }
}

/** A result of the own semester recitation that is in use */
export type OwnRecitation = {
  classId: string; studyYear: number; semester: Semester; numbers: number[]; result: RecitationResult
  /** The name of the academic year */
  year: string
}
type YearOnPage = StudentPage['years'][number]
type SemesterOnPage = YearOnPage['semesters'][number]
/** `recitation`: newest first. Empty: not recorded yet. Null: the student needs none, without a main class (11.3) */
export type MyGrades = Omit<StudentPage, 'years'> & {
  years: (Omit<YearOnPage, 'semesters'> & { semesters: (SemesterOnPage & { recitation: string[] | null })[] })[]
}

/** 11.10: the recitation beside the grades of each semester. `recitations` come newest first */
export function withRecitations(page: StudentPage, s: StudentState, recitations: OwnRecitation[]): MyGrades {
  // A class that was a mistake must not show, also not through a recitation (AS 12.10)
  const mains = s.memberships.filter((m) => m.kind === 'MAIN' && !m.mistakeActionId)
  const own = recitations.filter((r) => mains.some((m) => m.class.id === r.classId))
  const recitationOf = (studyYear: number, semester: Semester) => {
    const found = own.filter((r) => r.studyYear === studyYear && r.semester === semester)
    if (found.length === 0) return mains.some((m) => m.class.studyYear === studyYear) ? [] : null
    return found.map((r) => {
      const text = fillText(messages.semesterRecitation.result, {
        numbers: r.numbers.join(messages.ui.listSeparator), result: messages.semesterRecitation[r.result],
      })
      // After a repeat of the study year there are two
      return found.length > 1 ? `${text} (${leftToRight(r.year)})` : text
    })
  }
  return {
    ...page,
    // Also a study year or semester that has only a recitation
    years: [4, 3, 2, 1].flatMap((studyYear) => {
      const year = page.years.find((y) => y.studyYear === studyYear)
      const semesters = (['SECOND', 'FIRST'] as const).flatMap((semester) => {
        const found = year?.semesters.find((x) => x.semester === semester)
        if (!found && !own.some((r) => r.studyYear === studyYear && r.semester === semester)) return []
        const grades: SemesterOnPage = found ?? { semester, grade: null, counted: 0, of: 0, subjects: [] }
        return [{ ...grades, recitation: recitationOf(studyYear, semester) }]
      })
      if (semesters.length === 0) return []
      return [{ ...(year ?? { studyYear, grade: null, partial: false, onlySemester: null }), semesters }]
    }),
  }
}
