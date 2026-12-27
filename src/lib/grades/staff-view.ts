import { hundredths } from './display'
import { compare, keyOf, ZERO } from './fraction'
import { partialText, partName, partText, totalText, withShownGrade } from './student-view'
import {
  isReady, partsOf, resultNow, subjectGrade,
  type EnrollmentFact, type GradedPart, type Part, type PartGrade, type Source, type SubjectGrade,
} from './subject'

// The rows of an offering for a teacher and for admin (Requirement 13). A new field for a teacher needs a look at 13.3 first

export type TeacherPart = {
  key: string; name: string; percentage: string; grade: string | null
  /** 8.5: only the word, without the old class */
  moved: boolean
  notSubmitted: boolean; notCounted: boolean
}
export type TeacherRow = {
  enrollmentId: string; studentId: string; grade: string | null; passed: boolean | null; released: boolean; parts: TeacherPart[]
}

const toPart = (p: GradedPart): TeacherPart => ({
  key: p.key, name: partName(p), percentage: hundredths(p.percentage), grade: partText(p),
  moved: p.grade?.source === 'MOVED', notSubmitted: p.grade?.missing ?? false, notCounted: compare(p.percentage, ZERO) === 0,
})
const toRow = (e: EnrollmentFact, g: SubjectGrade, parts: GradedPart[]) => ({
  enrollmentId: e.id, studentId: e.studentId, passed: g.passed, released: g.final,
  grade: g.final ? totalText(g, e.offering.passMark) : partialText(parts),
})

/**
 * 13.1 to 13.3. Null: this student is not on the list of a teacher (AS 19.3, 8.10).
 * An admin grade of an exam without released results is hidden until the grade is final, because it shows that admin entered it
 */
export function teacherRow(e: EnrollmentFact): TeacherRow | null {
  if (e.endedOn || e.mistake) return null
  const g = subjectGrade(e)
  const parts = g.parts.map((p) => (!p.exam || g.final ? p : withShownGrade(e, p)))
  return { ...toRow(e, g, parts), parts: parts.map(toPart) }
}

export type AdminPart = TeacherPart & {
  source: Source | null
  /** 8.5: the old class */
  movedFrom: string | null
  /** entryKey(). saveAdminGrade() gets it back, to notice an old page (15.8) */
  entry: string
  /** The result of the exam now, also behind an admin grade. saveAdminGrade() gets it back: what admin saw is no news (7.5) */
  result: string | null
}
export type AdminRow = Omit<TeacherRow, 'parts'> & { state: 'FINAL' | 'READY' | 'NOT_READY' | 'ENDED' | 'MISTAKE'; parts: AdminPart[] }

export function adminRow(e: EnrollmentFact): AdminRow {
  const g = subjectGrade(e)
  return {
    ...toRow(e, g, g.parts),
    state: e.mistake ? 'MISTAKE' : e.endedOn ? 'ENDED' : g.final ? 'FINAL' : isReady(e, g) ? 'READY' : 'NOT_READY',
    parts: g.parts.map((p) => ({
      ...toPart(p), source: p.grade?.source ?? null, entry: entryKey(e, p.key), result: resultKeyOf(e, p),
      movedFrom: p.grade?.source === 'MOVED' ? e.transferredFrom?.className ?? null : null,
    })),
  }
}

/** The number of the last entry and the percentage: an admin grade is out of the percentage that the page showed */
export function entryKey(e: EnrollmentFact, key: string): string {
  const part = partsOf(e.offering).find((p) => p.key === key)
  return `${e.entered.get(key)?.number ?? 0} ${part ? hundredths(part.percentage) : '-'}`
}

/** Two results have the same text when samePoints() is true: the same attempt with the same points */
export const resultKey = ({ attemptId, movedFromId, points, total }: Pick<PartGrade, 'attemptId' | 'movedFromId' | 'points' | 'total'>) =>
  `${attemptId ?? movedFromId ?? 'none'} ${keyOf(points)} ${keyOf(total)}`
export function resultKeyOf(e: EnrollmentFact, part: Part): string | null {
  const result = part.exam && resultNow(e, part)
  return result && resultKey(result)
}
