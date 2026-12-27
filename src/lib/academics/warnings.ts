import { createHash } from 'node:crypto'
import type { Semester } from '@/generated/prisma/client'
import type { Day } from './calendar'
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
}
export type WarningCode = keyof WarningParams
export type Warning = { [C in WarningCode]: { code: C; params: WarningParams[C] } }[WarningCode]

/** An automatic change goes on in these cases, and stops for every other code (1.11). Spec 5 adds W24 */
const AUTOMATIC_GOES_ON: WarningCode[] = ['W13']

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
  return [{ student, warnings, fingerprint: createHash('sha256').update(text).digest('hex') }]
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
