import { createHash } from 'node:crypto'
import type { Semester } from '@/generated/prisma/client'
import type { Day, Slot } from './calendar'
import type { StudyYear } from './state'

type None = Record<string, never>

/** The parameters are exactly the numbers and names that admin sees. A later spec adds its codes here. */
export type WarningParams = {
  W1: { count: number; semester: string; subjects: string[] }
  W2: { count: number; semester: Semester }
  W3: { subject: string }
  W4: { subject: string }
  W5: { count: number }
  W6: None
  W7: { count: number }
  W8: { subject: string }
  W9: None
  W10: { class: string }
  W11: None
  W12: None
  W13: None
  W14: { label: 'PASSED' | 'STAYED' }
  W15: { studyYear: StudyYear }
  W16: None
  W17: { class: string }
  W18: { studyYear: StudyYear }
  // Lectures and attendance (spec 5)
  W19: { days: Day[] }
  W20: { slots: Slot[] }
  W21: { slots: Slot[] }
  W22: { teacher: string; subject: string; slots: Slot[] }
  W23: { subject: string; count: number; slots: Slot[] }
  W24: { subject: string; other: string; count: number }
  W25: { subject: string; count: number; slots: Slot[] }
  W26: None
  // Exams (spec 6)
  W27: { date: Day }
  W28: None
  W29: None
  W30: None
  W31: None
  W32: { date: Day }
  W33: None
  W34: None
  W35: None
  W36: None
  // Grades (spec 8). `students`: the old and new subject grade of each of them, for the dialog (1.3)
  W46: { total: string }
  W47: { count: number }
  W48: { exam: string; subject: string }
  W49: { count: number; students: GradeChange[] }
  W50: { count: number }
  W51: { count: number }
  W52: { label: 'PASSED' | 'STAYED' }
  W53: { subjects: string[] }
  W54: None
  // Two main classes on the same days (7.18)
  W55: { class: string; from: Day; to: Day }
  // W48 for an exam that is still a draft (spec 8)
  W56: { exam: string; subject: string }
  // Accounts with a phone or ID number of another form (spec 1, 23.1). Never the number: this goes into the audit log
  W57: None
  W58: None
  // The new account is an admin (spec 1, 4.12)
  W59: { name: string }
}
export type GradeChange = { name: string; old: string; new: string }
export type WarningCode = keyof WarningParams
export type Warning = { [C in WarningCode]: { code: C; params: WarningParams[C] } }[WarningCode]

/** An automatic change goes on in these cases, and stops for every other code (1.11) */
const AUTOMATIC_GOES_ON: WarningCode[] = ['W13', 'W24']

export type WarningGroup = {
  /** Null: about the whole action, not one student */
  student: { id: string; name: string } | null
  warnings: Warning[]
  /** Sent back unchanged when admin confirms */
  fingerprint: string
}

export function groupWarnings(student: WarningGroup['student'], warnings: Warning[]): WarningGroup[] {
  if (warnings.length === 0) return []
  const lines = warnings.map((w) => JSON.stringify([w.code, Object.entries(w.params).sort()])).sort()
  const text = JSON.stringify([student?.id ?? null, lines])
  // Only these two: the browser gets the groups, and callers may pass the whole state of a student
  const shown = student && { id: student.id, name: student.name }
  return [{ student: shown, warnings, fingerprint: createHash('sha256').update(text).digest('hex') }]
}

/** Null: go on. Otherwise the action stops and saves nothing. */
export function unconfirmed(
  groups: WarningGroup[],
  confirmed: string[],
  automatic: boolean
): WarningGroup[] | null {
  if (groups.length === 0) return null // Also when admin confirmed warnings that are gone now
  if (automatic) {
    const stops = groups.filter((group) =>
      group.warnings.some(({ code }) => !AUTOMATIC_GOES_ON.includes(code))
    )
    return stops.length > 0 ? stops : null
  }
  const now = groups.map((group) => group.fingerprint).sort()
  const seen = [...new Set(confirmed)].sort()
  const same = now.length === seen.length && now.every((fingerprint, i) => fingerprint === seen[i])
  return same ? null : groups
}

/** For an audit entry: W49 without the names and grades of the students. The number says the same */
export const withoutNames = (w: Warning) => (w.code === 'W49' ? { code: w.code, params: { count: w.params.count } } : w)

/** The warnings about the whole action, or about one student, for the audit entry (1.9) */
export const warningsFor = (groups: WarningGroup[], studentId?: string): Warning[] =>
  groups.find((group) => group.student?.id === studentId)?.warnings ?? []
