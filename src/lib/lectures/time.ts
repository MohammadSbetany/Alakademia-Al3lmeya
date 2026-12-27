import type { Day, Now, Slot, Time } from '@/lib/academics/calendar'
import type { MessageKey } from '@/lib/i18n'

// Everything here is pure, and compares what the clock in Hebron shows. No time zone takes part.

export type { Slot }

const reached = (day: Day, time: Time, now: Now) => now.day > day || (now.day === day && now.time >= time)

export const hasStarted = (s: Slot, now: Now): boolean => reached(s.day, s.start, now)
export const hasEnded = (s: Slot, now: Now): boolean => reached(s.day, s.end, now)
/** 6.3, 6.4: the lecture day, not the end of the lecture */
export const dayHasEnded = (s: Slot, now: Now): boolean => now.day > s.day
export const sameSlot = (a: Slot, b: Slot): boolean => a.day === b.day && a.start === b.start && a.end === b.end
/** 1.3: one that starts when the other one ends is no overlap */
export const overlap = (a: Slot, b: Slot): boolean => a.day === b.day && a.start < b.end && b.start < a.end

/** 6.2 to 6.8. Null: may record now. `now` is the moment when the request arrived */
export function recordingRefused(s: Slot, role: 'ADMIN' | 'TEACHER', now: Now): MessageKey | null {
  if (!hasStarted(s, now)) return 'lectures.notStarted'
  if (role === 'TEACHER' && dayHasEnded(s, now)) return 'lectures.dayEnded'
  return null
}

/** First and last day */
export type Period = { start: Day; end: Day }

/** 3.2: the semester, or the rest of it while it runs */
export const defaultPeriod = (semester: Period, today: Day): Period =>
  semester.start < today && today <= semester.end ? { start: today, end: semester.end } : { ...semester }

export type WeeklyTime = { weekday: number; start: Time; end: Time } // 0 is Sunday
export const MAX_LECTURES = 200

/** 3.1 to 3.8. `existing` has the scheduled lectures of the offering */
export function weeklySlots(
  times: WeeklyTime[],
  { start: first, end: last }: Period,
  existing: Slot[]
): { create: Slot[]; exists: Slot[] } | { error: MessageKey } {
  const empty = times.length === 0 || times.some((t) => !t.start || !t.end) || !first || !last
  if (empty) return { error: 'lectures.timesRequired' }
  if (times.some((t) => t.end <= t.start)) return { error: 'lectures.endBeforeStart' }
  // Two lectures of one offering cannot start together (2.5)
  if (new Set(times.map((t) => `${t.weekday} ${t.start}`)).size < times.length) return { error: 'lectures.alreadyExists' }
  if (last < first) return { error: 'academics.endBeforeStart' }

  const starts = new Set(existing.map((s) => `${s.day} ${s.start}`))
  const create: Slot[] = []
  const exists: Slot[] = []
  const inOrder = [...times].sort((a, b) => a.start.localeCompare(b.start))
  for (let day = first; day <= last; day = nextDay(day)) {
    const weekday = asUtc(day).getUTCDay()
    for (const { start, end } of inOrder.filter((t) => t.weekday === weekday)) {
      ;(starts.has(`${day} ${start}`) ? exists : create).push({ day, start, end })
      if (create.length > MAX_LECTURES) return { error: 'lectures.tooMany' }
    }
  }
  return create.length > 0 ? { create, exists } : { error: 'lectures.nothingNew' }
}

const asUtc = (day: Day) => new Date(`${day}T00:00:00Z`)
const nextDay = (day: Day): Day => new Date(asUtc(day).getTime() + 86_400_000).toISOString().slice(0, 10)
