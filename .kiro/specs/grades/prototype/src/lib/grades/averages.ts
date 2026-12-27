import type { Semester } from '@/generated/prisma/enums'
import type { Day } from '@/lib/academics/calendar'
import { earlierEnrollments, leftOutSubjects } from '@/lib/academics/rules'
import type { StudentState } from '@/lib/academics/state'
import { average, type Fraction } from './fraction'
import { subjectGrade, type EnrollmentFact, type SubjectGrade } from './subject'

// Pure. Requirement 9. Only final subject grades come in here (9.12)

export type Slot = { studyYear: number; semester: Semester }
export type SubjectRow = {
  subjectId: string; subject: string
  /** The enrollment whose final grade counts (9.1). Null: none is final yet, or the subject is left out */
  counting: { fact: EnrollmentFact; grade: SubjectGrade } | null
  /** The other ones with a final grade (12.5) */
  earlier: { fact: EnrollmentFact; grade: SubjectGrade }[]
  /** The latest enrollment, also when its grade is partial */
  latest: EnrollmentFact | null
}
export type SemesterGrade = { semester: Semester; subjects: SubjectRow[]; count: number; total: number; value: Fraction | null; partial: boolean }
export type YearGrade = {
  studyYear: number; semesters: SemesterGrade[]; finished: boolean; value: Fraction | null
  /** 9.8: a finished year with subjects of one semester only */
  onlySemester: Semester | null
}
export type StudentGrades = { years: YearGrade[]; overall: Fraction | null; finishedYears: number[] }

const order = (o: { yearStart: Day; semester: Semester }) => `${o.yearStart} ${o.semester === 'FIRST' ? 1 : 2}`
/** 9.1: the latest semester, then the one that was created last */
const newestFirst = (a: EnrollmentFact, b: EnrollmentFact) =>
  order(b.offering).localeCompare(order(a.offering)) || b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1)

/** 9.2: the place of one enrollment in the program */
export function slotOf(s: StudentState, enrollmentId: string, today: Day): Slot {
  const e = s.enrollments.find((x) => x.id === enrollmentId)!
  const first = earlierEnrollments(s, e.offering, today)[0]
  return { studyYear: e.countedStudyYear, semester: first ? ownSemester(s, first) : ownSemester(s, e) }
}
function ownSemester(s: StudentState, e: StudentState['enrollments'][number]): Semester {
  if (e.countedYearSource === 'LEFT_OUT') {
    const classes = s.memberships
      .filter((m) => m.kind === 'MAIN' && !m.endedOn && !m.mistakeActionId && m.class.studyYear === e.countedStudyYear && m.id !== e.membershipId)
      .sort((a, b) => a.class.year.startDate.localeCompare(b.class.year.startDate) || a.openedAt.getTime() - b.openedAt.getTime())
    for (const m of classes) {
      const link = m.class.links.find((l) => l.offering.subjectId === e.offering.subjectId)
      if (link) return link.offering.semester
    }
  }
  return e.offering.semester
}

/** The counting grade of each subject, and the places of the subjects without one */
export function subjectRows(s: StudentState, facts: EnrollmentFact[], today: Day): { slot: Slot; row: SubjectRow }[] {
  const bySubject = new Map<string, EnrollmentFact[]>()
  for (const f of facts) {
    if (f.endedOn || f.mistake) continue
    bySubject.set(f.offering.subjectId, [...(bySubject.get(f.offering.subjectId) ?? []), f])
  }
  const rows = [...bySubject.values()].map((list): { slot: Slot; row: SubjectRow } => {
    const sorted = [...list].sort(newestFirst)
    const [counting = null, ...earlier] = sorted.map((fact) => ({ fact, grade: subjectGrade(fact) })).filter((x) => x.grade.final)
    const place = counting?.fact ?? sorted[0]
    return { slot: slotOf(s, place.id, today), row: { subjectId: place.offering.subjectId, subject: place.offering.subject, counting, earlier, latest: sorted[0] } }
  })
  for (const l of leftOutSubjects(s)) {
    rows.push({ slot: { studyYear: l.studyYear, semester: l.semester }, row: { subjectId: l.subjectId, subject: l.subject, counting: null, earlier: [], latest: null } })
  }
  return rows
}

export function studentGrades(s: StudentState, facts: EnrollmentFact[], today: Day): StudentGrades {
  const rows = subjectRows(s, facts, today)
  const years = [...new Set(rows.map((r) => r.slot.studyYear))].sort().map((studyYear): YearGrade => {
    const semesters = (['FIRST', 'SECOND'] as const).flatMap((semester): SemesterGrade[] => {
      const subjects = rows.filter((r) => r.slot.studyYear === studyYear && r.slot.semester === semester).map((r) => r.row)
      if (subjects.length === 0) return []
      const values = subjects.flatMap((r) => (r.counting ? [r.counting.grade.value] : []))
      return [{ semester, subjects, count: values.length, total: subjects.length, value: average(values), partial: values.length < subjects.length }]
    })
    const finished = passedYear(s, studyYear) && semesters.every((x) => !x.partial)
    return {
      studyYear, semesters, finished, value: average(semesters.flatMap((x) => (x.value ? [x.value] : []))),
      onlySemester: finished && semesters.length === 1 ? semesters[0].semester : null,
    }
  })
  const finished = years.filter((y) => y.finished)
  return { years, overall: average(finished.map((y) => y.value!)), finishedYears: finished.map((y) => y.studyYear) }
}

/** 9.7: the latest year result for this study year */
export function passedYear(s: StudentState, studyYear: number): boolean {
  const results = s.memberships
    .filter((m) => m.kind === 'MAIN' && !m.mistakeActionId && m.result && m.class.studyYear === studyYear)
    .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime())
  return results[0]?.result === 'PASSED'
}
