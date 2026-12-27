import type { MessageKey } from '@/lib/i18n'
import { hebronDay, startOfDay, type Day } from '@/lib/academics/calendar'

export type ExamType = 'MIDTERM' | 'FINAL' | 'ADDITIONAL' | 'DEMO'
export type Settings = {
  startsAt: Date | null; endsAt: Date | null; durationMinutes: number | null
  shuffleQuestions: boolean; shuffleOptions: boolean; name: string | null
}
export type ExamFacts = Pick<Settings, 'startsAt' | 'endsAt' | 'durationMinutes'> & {
  type: ExamType; publishedAt: Date | null; cancelledAt: Date | null
}

export type ExamState = 'CANCELLED' | 'DRAFT' | 'RELEASED' | 'PUBLISHED' | 'RUNNING' | 'ENDED'
/** 9.9. `released` comes from examReleases(), the one check */
export function examState(e: ExamFacts, released: boolean, now: Date): ExamState {
  if (e.cancelledAt) return 'CANCELLED'
  if (!e.publishedAt) return 'DRAFT'
  if (released) return 'RELEASED'
  if (e.startsAt! > now) return 'PUBLISHED'
  return e.endsAt! > now ? 'RUNNING' : 'ENDED'
}

export type Missing = 'dates' | 'duration' | 'questions'
/** 9.6 and 13.4 */
export const missingFor = (e: Pick<Settings, 'startsAt' | 'endsAt' | 'durationMinutes'>, questions: number): Missing[] => [
  ...(e.startsAt && e.endsAt ? [] : ['dates' as const]), ...(e.durationMinutes ? [] : ['duration' as const]),
  ...(questions > 0 ? [] : ['questions' as const]),
]

/** 9.3 in its order. `endChanged`: only a new end must not have passed */
export function checkDates(s: Pick<Settings, 'startsAt' | 'endsAt' | 'durationMinutes'>, endChanged: boolean, now: Date): MessageKey | null {
  const { startsAt, endsAt, durationMinutes: d } = s
  if (startsAt && endsAt && endsAt <= startsAt) return 'exams.endBeforeStart'
  if (endChanged && endsAt && endsAt <= now) return 'exams.endPassed'
  if (d !== null && (!Number.isInteger(d) || d < 1 || d > 600)) return 'exams.durationInvalid'
  if (startsAt && endsAt && d !== null && d * 60_000 > endsAt.getTime() - startsAt.getTime()) return 'exams.durationTooLong'
  return null
}

const equal = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b)

/**
 * 8.12: the page sends what it showed (`seen`) and what the user wants. Only a field that the user changed is saved.
 * Null: another person changed the same field to something else
 */
export function mergeSettings(saved: Settings, seen: Settings, wanted: Settings): Partial<Settings> | null {
  const changes: Partial<Settings> = {}
  for (const key of Object.keys(wanted) as (keyof Settings)[]) {
    if (equal(wanted[key], seen[key]) || equal(wanted[key], saved[key])) continue
    if (!equal(saved[key], seen[key])) return null
    Object.assign(changes, { [key]: wanted[key] })
  }
  return changes
}

/** W27: the days of a new start or end that are outside the semester */
export const outsideDays = (moments: (Date | null | undefined)[], semester: { start: Day; end: Day }): Day[] =>
  [...new Set(moments.filter((m) => m != null).map(hebronDay))].filter((d) => d < semester.start || d > semester.end).sort()

/** W32: the makeup exam still runs when the next semester starts */
export const reachesNextSemester = (endsAt: Date, nextStart: Day | null): boolean => nextStart !== null && endsAt > startOfDay(nextStart)

/** 7.2 and 8.7: above 0 and up to 100, at most 2 decimals */
export const validShare = (value: string): boolean => /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) > 0 && Number(value) <= 100
