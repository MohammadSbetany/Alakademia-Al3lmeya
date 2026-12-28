/** A full day in Asia/Hebron, written YYYY-MM-DD. Two of them compare correctly as text. */
export type Day = string
/** What the clock in Hebron shows, written HH:MM. Two of them compare correctly as text. */
export type Time = string
/** From hebronNow() */
export type Now = { day: Day; time: Time }
/** The time of a lecture */
export type Slot = { day: Day; start: Time; end: Time }

const PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Hebron',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function hebronClock(instant: Date): { day: Day; asUtc: number } {
  const p = Object.fromEntries(PARTS.formatToParts(instant).map(({ type, value }) => [type, value]))
  const day = `${p.year}-${p.month}-${p.day}`
  return { day, asUtc: Date.parse(`${day}T${p.hour}:${p.minute}:${p.second}Z`) }
}

export const hebronDay = (instant: Date): Day => hebronClock(instant).day

/** The day on which something with this end was over. An end at 00:00 is the end of the day before, not a moment of the new day */
export const hebronEndDay = (end: Date): Day => hebronDay(new Date(end.getTime() - 1))

/** The moment the day starts in Hebron, in summer and winter time. For lectures and exams (specs 5 to 7) */
export function startOfDay(day: Day): Date {
  const midnight = Date.parse(`${day}T00:00:00Z`)
  let start = midnight
  // The second round corrects the offset on the days when the clock changes
  for (let i = 0; i < 2; i++) start = midnight - (hebronClock(new Date(start)).asUtc - start)
  return new Date(start)
}

/** What the clock in Hebron shows at this moment, for example { day: '2026-10-05', time: '09:30' } */
export function hebronNow(instant: Date): Now {
  const { day, asUtc } = hebronClock(instant)
  return { day, time: new Date(asUtc).toISOString().slice(11, 16) }
}

/**
 * The moment at which the clock in Hebron shows this day and time (spec 6, 9.1).
 * An hour that comes twice in autumn: the first one. A time that is skipped in spring: one hour later
 */
export function hebronMoment(day: Day, time: string): Date {
  const local = Date.parse(`${day}T${time}:00Z`)
  const withRuleOf = (near: number) => new Date(local - (hebronClock(new Date(near)).asUtc - near))
  // With the clock rule of the day before and of the day after
  const [before, after] = [withRuleOf(local - 86_400_000), withRuleOf(local + 86_400_000)]
  return hebronClock(before).asUtc !== local && hebronClock(after).asUtc === local ? after : before
}

export const dayBefore = (day: Day): Day => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10)

// Prisma gives a DATE column as midnight UTC. Only the query files use these two
export const toColumn = (day: Day): Date => new Date(`${day}T00:00:00Z`)
export const fromColumn = (value: Date): Day => value.toISOString().slice(0, 10)
