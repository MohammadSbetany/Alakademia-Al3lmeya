import { convertArabicDigits, normalizeName } from '@/lib/security/normalize'

// Pure. The text for WhatsApp (3.1 to 3.3). It has only what is in these two types

export type MessageFacts = { className: string; subject: string; exam: string; names: string[] }
/** The fixed words, from ar.ts */
export type MessageWords = Record<'greeting' | 'className' | 'subject' | 'exam' | 'names' | 'closing', string>

/** The invisible mark RLM for Arabic direction. With it, a line that starts with a number also begins on the right */
const RLM = '\u200F'

export function fullMarksMessage({ className, subject, exam, names }: MessageFacts, words: MessageWords): string {
  // normalizeName gives one line without direction characters, whatever is saved
  const label = (word: string, value: string) => `${word}: ${convertArabicDigits(normalizeName(value))}`
  return [
    words.greeting, '',
    label(words.className, className), label(words.subject, subject), label(words.exam, exam), '',
    `${words.names}:`, ...names.map((name, i) => `${i + 1}. ${normalizeName(name)}`), '',
    words.closing,
  ].map((line) => line && RLM + line).join('\n')
}
