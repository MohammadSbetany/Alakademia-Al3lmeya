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

const dateText = (year: number, month: number, day: number) => `${day} ${months[month - 1]} ${year}`
const timeText = (hour: number, minute: number) =>
  `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? morning : afternoon}`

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
function formatClock(value: string): string {
  const [hour, minute] = numbers(value, ':')
  return timeText(hour, minute)
}
/** Both times, without the day */
export const formatSlot = ({ start, end }: { start: string; end: string }) =>
  `${formatClock(start)} – ${formatClock(end)}`
