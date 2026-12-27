import type { MessageKey } from '@/lib/i18n'
import { cleanText, isBlank, lengthOf } from '@/lib/question-bank/text' // Not the index: request-makeup.ts uses this file

const MAX_NOTE = 500
/** The reason of a request, or the note of admin. Null: nothing that anybody could read */
export function checkNote(input: string): { ok: true; text: string | null } | { ok: false; error: MessageKey } {
  const text = cleanText(input)
  if (text.includes('\0') || !text.isWellFormed()) return { ok: false, error: 'academics.staleData' } // PostgreSQL cannot store it
  if (lengthOf(text) > MAX_NOTE) return { ok: false, error: 'questionBank.tooLong' }
  return { ok: true, text: isBlank(text) ? null : text }
}
