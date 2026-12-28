import { messages } from './messages/ar'

// Every text is put together here. Intl may only be asked for numbers: each browser has its own version of the Arabic
// texts, and Safari writes a comma between month and year. Then the page differs from the one of the server, and React
// draws all of it again. Western digits (0123) are the answer to question 13 in docs/open-questions.md

// Times are stored in UTC and shown in Hebron time
const HEBRON = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Hebron',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
})
const { months, weekdays, morning, afternoon, dateTime } = messages.dates

// A line does not end between the day and its month, or between a time and its last letter
const dateText = (year: number, month: number, day: number) => `${day}\u00A0${months[month - 1]} ${year}`
const timeText = (hour: number, minute: number) =>
  `${hour % 12 || 12}:${String(minute).padStart(2, '0')}\u00A0${hour < 12 ? morning : afternoon}`

const inHebron = (value: Date) =>
  Object.fromEntries(HEBRON.formatToParts(value).map(({ type, value: part }) => [type, Number(part)]))

export function formatDate(value: Date): string {
  const { year, month, day } = inHebron(value)
  return dateText(year, month, day)
}
export function formatTime(value: Date): string {
  const { hour, minute } = inHebron(value)
  return timeText(hour, minute)
}
export const formatDateTime = (value: Date) =>
  dateTime.replace('{date}', formatDate(value)).replace('{time}', formatTime(value))

// A calendar day (YYYY-MM-DD) and a time (HH:MM) of a lecture are what the clock in Hebron shows already
const numbers = (value: string, separator: string) => value.split(separator).map(Number)

export function formatDay(value: string): string {
  const [year, month, day] = numbers(value, '-')
  return dateText(year, month, day)
}
export const formatWeekday = (value: string): string => weekdays[new Date(`${value}T00:00:00Z`).getUTCDay()]
/** YYYY-MM */
export function formatMonth(value: string): string {
  const [year, month] = numbers(value, '-')
  return `${months[month - 1]} ${year}`
}
export function formatClock(value: string): string {
  const [hour, minute] = numbers(value, ':')
  return timeText(hour, minute)
}
/** Both times, without the day */
export const formatSlot = ({ start, end }: { start: string; end: string }) =>
  `${formatClock(start)} – ${formatClock(end)}`

/** Keeps "2026-2027" in its order inside an Arabic text. In JSX use <bdi dir="ltr"> */
export const leftToRight = (value: string) => `\u2066${value}\u2069`

/** The same for the two years on the site, where a line must not end after their hyphen */
export const unbrokenYears = (value: string) => leftToRight(value.replace('-', '-\u2060'))
