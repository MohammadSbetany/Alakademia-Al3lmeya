import type { ExamType } from '@/generated/prisma/client'
import { hebronDay, hebronEndDay, startOfDay, type Day } from '@/lib/academics/calendar'
import type { MessageKey } from '@/lib/i18n'

// Pure functions: the pages and the operations use the same rules.

type Dates = { startsAt: Date | null; endsAt: Date | null; durationMinutes: number | null }
/** What people set on the page of an exam. The midterm and the final have no name */
export type Settings = Dates & { shuffleQuestions: boolean; shuffleOptions: boolean; name: string | null }
export type ExamFacts = Dates & { type: ExamType; publishedAt: Date | null; cancelledAt: Date | null }

export type ExamState = 'CANCELLED' | 'DRAFT' | 'RELEASED' | 'PUBLISHED' | 'RUNNING' | 'ENDED'

/** 9.9. `released` comes from examReleases(), the one check. stateOf() gives the same answer in SQL */
export function examState(e: ExamFacts, released: boolean, now: Date): ExamState {
  if (e.cancelledAt) return 'CANCELLED'
  if (!e.publishedAt) return 'DRAFT'
  if (released) return 'RELEASED'
  if (e.startsAt! > now) return 'PUBLISHED' // A published exam always has its dates
  return e.endsAt! > now ? 'RUNNING' : 'ENDED'
}

export type Missing = 'dates' | 'duration' | 'questions'

/** 9.6 and 13.4 */
export const missingFor = (e: Dates, questions: number): Missing[] => [
  ...(e.startsAt && e.endsAt ? [] : (['dates'] as const)),
  ...(e.durationMinutes ? [] : (['duration'] as const)),
  ...(questions > 0 ? [] : (['questions'] as const)),
]

const MAX_MINUTES = 600

/** 9.3 in its order. `endChanged`: only a new end must not have passed */
export function checkDates({ startsAt, endsAt, durationMinutes: minutes }: Dates, endChanged: boolean, now: Date): MessageKey | null {
  if (startsAt && endsAt && endsAt <= startsAt) return 'exams.endBeforeStart'
  if (endChanged && endsAt && endsAt <= now) return 'exams.endPassed'
  if (minutes === null) return null
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) return 'exams.durationInvalid'
  const tooLong = startsAt && endsAt && minutes * 60_000 > endsAt.getTime() - startsAt.getTime()
  return tooLong ? 'exams.durationTooLong' : null
}

const equal = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b)

/**
 * 8.12: the page sends what it showed (`seen`) and what the user wants. Only a field that the user changed is saved.
 * Null: another person changed the same field to something else.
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

/** W27: the days of a new start or end that are outside the semester, each one once */
export const outsideDays = (
  { startsAt, endsAt }: { startsAt?: Date | null; endsAt?: Date | null }, semester: { start: Day; end: Day }
): Day[] =>
  [...new Set([...(startsAt ? [hebronDay(startsAt)] : []), ...(endsAt ? [hebronEndDay(endsAt)] : [])])]
    .filter((day) => day < semester.start || day > semester.end)
    .sort()

/** W32: the makeup exam still runs when the next semester starts */
export const reachesNextSemester = (endsAt: Date, nextStart: Day | null): boolean =>
  nextStart !== null && endsAt > startOfDay(nextStart)

/** A percentage (7.2) or points (8.7): above 0 and up to 100, with at most 2 decimals */
export const validShare = (value: string): boolean =>
  /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) > 0 && Number(value) <= 100

/** 11.6: the first moment that is too late for a request. requestTime in exam-release.ts says the same in SQL */
export const requestDeadline = ({ type, endsAt }: { type: ExamType; endsAt: Date | null }): Date =>
  new Date(endsAt!.getTime() + (type === 'DEMO' ? 0 : 24 * 3_600_000)) // A published exam always has its dates

type OwnTimes = { type: ExamType; examEndsAt: Date; /** The end of the own period */ endsAt: Date; released: boolean }
/**
 * exam-taking 7.9: before this moment the results cannot be visible to this student. They can come later, because of a
 * makeup exam or a request of another student. The student must not learn this, so it looks only at the exam and the own
 * period. After the release only an own makeup exam still holds them back (12.3).
 */
export const resultsFrom = ({ type, examEndsAt, endsAt, released }: OwnTimes): Date => {
  const waits = requestDeadline({ type, endsAt: examEndsAt })
  return released || endsAt > waits ? endsAt : waits
}
