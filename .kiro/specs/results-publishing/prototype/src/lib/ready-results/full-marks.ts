import { compare, equal, ZERO } from '@/lib/grades/fraction'
import { gradeInUse, partsOf, type EnrollmentFact, type PartGrade } from '@/lib/grades/subject'

// Pure. Who has full marks, from the grade in use of `grades`. Nothing is calculated a second time

/** The grade that this exam gives the student now (2.1 to 2.8). The exam is released: the caller has checked it */
export function countedGrade(e: EnrollmentFact, examId: string): PartGrade | null {
  const part = partsOf(e.offering).find((p) => p.key === examId), result = e.results.get(examId)
  if (!part || !result || compare(result.total, ZERO) === 0) return null // 2.2: an exam without points gives no names
  const grade = gradeInUse(e, part)
  if (!grade || grade.missing) return null
  // 2.8: an own makeup exam is open. A final grade still has the old attempt, but the message waits for the new one
  return result.visible || grade.source === 'ADMIN' ? grade : null
}

/** 2.2: exactly all points. Compared as fractions, never as rounded texts */
export function hasFullMarks(e: EnrollmentFact, examId: string): boolean {
  const grade = countedGrade(e, examId)
  return grade !== null && equal(grade.points, grade.total)
}
