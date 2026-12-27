import type { Day } from '@/lib/academics/calendar'
import type { MessageKey } from '@/lib/i18n'

/** What the clock in Hebron shows, written HH:MM. Two of them compare correctly as text. */
export type Time = string
export type Slot = { day: Day; start: Time; end: Time }
/** From hebronNow() */
export type Now = { day: Day; time: Time }

const reached = (day: Day, time: Time, now: Now) => now.day > day || (now.day === day && now.time >= time)

export const hasStarted = (s: Slot, now: Now) => reached(s.day, s.start, now)
export const hasEnded = (s: Slot, now: Now) => reached(s.day, s.end, now)
/** 6.3, 6.4: the lecture day, not the end of the lecture */
export const dayHasEnded = (s: Slot, now: Now) => now.day > s.day
export const sameSlot = (a: Slot, b: Slot) => a.day === b.day && a.start === b.start && a.end === b.end
/** 1.3: one that starts when the other one ends is no overlap */
export const overlap = (a: Slot, b: Slot) => a.day === b.day && a.start < b.end && b.start < a.end

/** 6.2 to 6.8. Null: may record now. `now` is the moment when the request arrived */
export function recordingRefused(s: Slot, role: 'ADMIN' | 'TEACHER', now: Now): MessageKey | null {
  if (!hasStarted(s, now)) return 'lectures.notStarted'
  if (role === 'TEACHER' && dayHasEnded(s, now)) return 'lectures.dayEnded'
  return null
}

export type WeeklyTime = { weekday: number; start: Time; end: Time } // 0 is Sunday
export const MAX_LECTURES = 200

/** 3.1 to 3.8. `existing` has the scheduled lectures of the offering. Pure calendar days, so no clock change matters */
export function weeklySlots(
  times: WeeklyTime[], from: Day, to: Day, existing: Slot[]
): { create: Slot[]; exists: Slot[] } | { error: MessageKey } {
  if (times.some((t) => t.end <= t.start)) return { error: 'lectures.endBeforeStart' }
  if (to < from) return { error: 'academics.endBeforeStart' }
  const starts = new Set(existing.map((s) => `${s.day} ${s.start}`))
  const create: Slot[] = []
  const exists: Slot[] = []
  const inOrder = [...times].sort((a, b) => a.start.localeCompare(b.start))
  for (let day = from; day <= to; day = nextDay(day)) {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    for (const { start, end } of inOrder.filter((t) => t.weekday === weekday)) {
      (starts.has(`${day} ${start}`) ? exists : create).push({ day, start, end })
      if (create.length > MAX_LECTURES) return { error: 'lectures.tooMany' }
    }
  }
  return create.length > 0 ? { create, exists } : { error: 'lectures.nothingNew' }
}

const nextDay = (day: Day): Day => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
