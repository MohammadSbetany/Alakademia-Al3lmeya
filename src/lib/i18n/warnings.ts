import type { Warning } from '@/lib/academics'
import { formatDate } from './format'
import { messages } from './messages/ar'

/** Replaces {name} in a message text */
export function fillText(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => String(params[name] ?? whole))
}

/** The Arabic text of a warning. A new code without a text does not compile. */
export function warningText(warning: Warning): string {
  const shown: Record<string, string | number> = {}
  for (const [name, value] of Object.entries(warning.params)) {
    if (!Array.isArray(value)) shown[name] = value // The dialog lists the subjects of W1 below the text
  }
  if (warning.code === 'W2') shown.semester = messages.academics.semester[warning.params.semester]
  if (warning.code === 'W14') shown.label = messages.academics.status[warning.params.label]
  if (warning.code === 'W15' || warning.code === 'W18') {
    shown.studyYear = messages.academics.studyYear[warning.params.studyYear]
  }
  if (warning.code === 'W27' || warning.code === 'W32') {
    shown.date = formatDate(new Date(`${warning.params.date}T12:00:00Z`)) // Noon is the same day in Hebron
  }
  const texts: Record<Warning['code'], string> = messages.warning
  return fillText(texts[warning.code], shown)
}
