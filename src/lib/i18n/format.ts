// Times are stored in UTC and shown in Hebron time
const TIME_ZONE = 'Asia/Hebron'

// Western digits (0123), the answer to question 13 in docs/open-questions.md
const DIGITS = 'latn'

function formatter(options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('ar-PS', { ...options, timeZone: TIME_ZONE, numberingSystem: DIGITS })
}

const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', hour12: true }

// A line does not end between the day and its month, or between a time and its last letter
const together = (text: string) => text.replace(/^(\d+) /, '$1\u00A0').replace(/ (\S)$/, '\u00A0$1')

const date = formatter(DATE)
const time = formatter(TIME)
const dateTime = formatter({ ...DATE, ...TIME })

export const formatDate = (value: Date) => together(date.format(value))
export const formatTime = (value: Date) => together(time.format(value))
export const formatDateTime = (value: Date) => together(dateTime.format(value))

// A calendar day (YYYY-MM-DD) and a time (HH:MM) of a lecture are what the clock in Hebron shows already.
// They are read and formatted as UTC, so no time zone can move them
const asWritten = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('ar-PS', { ...options, timeZone: 'UTC', numberingSystem: DIGITS })
const day = asWritten(DATE)
const weekday = asWritten({ weekday: 'long' })
const clock = asWritten(TIME)

const dayAsUtc = (value: string) => new Date(`${value}T00:00:00Z`)
const formatClock = (value: string) => together(clock.format(new Date(`1970-01-01T${value}:00Z`)))

export const formatDay = (value: string) => together(day.format(dayAsUtc(value)))
export const formatWeekday = (value: string) => weekday.format(dayAsUtc(value))
/** Both times, without the day */
export const formatSlot = ({ start, end }: { start: string; end: string }) =>
  `${formatClock(start)} – ${formatClock(end)}`

/** Keeps "2026-2027" in its order inside an Arabic text. In JSX use <bdi dir="ltr"> */
export const leftToRight = (value: string) => `\u2066${value}\u2069`

/** The same for the two years on the site, where a line must not end after their hyphen */
export const unbrokenYears = (value: string) => leftToRight(value.replace('-', '-\u2060'))
