import type { Warning } from '@/lib/academics'
import { counted } from './counted'
import { formatDay, formatSlot } from './format'
import { messages } from './messages/ar'

/**
 * Replaces {name} in a message text. {count:minute} becomes the number with this noun of messages.nouns,
 * and {count:student:genitive} the same after a preposition or as the second part of a genitive.
 */
export function fillText(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)(?::(\w+))?(:genitive)?\}/g, (whole, name: string, noun?: string, genitive?: string) => {
    const value = params[name]
    if (value === undefined) return whole
    return noun ? counted(noun as keyof typeof messages.nouns, Number(value), genitive !== undefined) : String(value)
  })
}

/** The Arabic text of a warning. A new code without a text does not compile. */
export function warningText(warning: Warning): string {
  const shown: Record<string, string | number> = {}
  for (const [name, value] of Object.entries(warning.params)) {
    if (!Array.isArray(value)) shown[name] = value // The dialog lists the subjects of W1 and warningDates() below the text
  }
  if (warning.code === 'W2') shown.semester = messages.academics.semester[warning.params.semester]
  if (warning.code === 'W53') shown.subjects = warning.params.subjects.join(messages.ui.listSeparator)
  if (warning.code === 'W14' || warning.code === 'W52') shown.label = messages.academics.status[warning.params.label]
  if (warning.code === 'W15' || warning.code === 'W18') {
    shown.studyYear = messages.academics.studyYear[warning.params.studyYear]
  }
  if (warning.code === 'W27' || warning.code === 'W32') {
    shown.date = formatDay(warning.params.date)
  }
  if (warning.code === 'W55') {
    shown.from = formatDay(warning.params.from)
    shown.to = formatDay(warning.params.to)
  }
  const texts: Record<Warning['code'], string> = messages.warning
  const dates = datesOf(warning)
  if (dates.length > 1) return fillText(texts[warning.code].replace(DATE_AND_TIME, ''), shown)
  return fillText(texts[warning.code], { ...shown, ...dates[0] })
}

/** The place of the date in a text, with the colon or comma before it */
const DATE_AND_TIME = /\S \{date\}(\S \{time\})?/

function datesOf({ params }: Warning): { date: string; time?: string }[] {
  if ('slots' in params) return params.slots.map((slot) => ({ date: formatDay(slot.day), time: formatSlot(slot) }))
  return 'days' in params ? params.days.map((day) => ({ date: formatDay(day) })) : []
}

/**
 * The lines for the list below the text of a warning about lectures. Empty when the text has its only date.
 * W25 always has its lines, because its text does not say which lecture it is.
 */
export function warningDates(warning: Warning): string[] {
  const dates = datesOf(warning)
  const { warningDate, warningSubjectDate } = messages.lectures.new
  if (warning.code === 'W25') {
    return dates.map((date) => fillText(warningSubjectDate, { ...date, subject: warning.params.subject }))
  }
  if (dates.length < 2) return []
  return dates.map(({ date, time }) => (time === undefined ? date : fillText(warningDate, { date, time })))
}
