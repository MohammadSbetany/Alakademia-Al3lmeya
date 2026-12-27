import { convertArabicDigits, normalizeName } from '@/lib/security/normalize'

// Pure. The text for WhatsApp (3.1 to 3.3)

export type MessageFacts = { className: string; subject: string; exam: string; names: string[] }
/** The fixed words, from ar.ts */
export type MessageWords = { greeting: string; className: string; subject: string; exam: string; names: string; closing: string }

/** Every line begins on the right, also one that begins with a number */
const RLM = '\u200F'
const line = (text: string) => (text ? RLM + text : '')
/** One line without direction characters, whatever is saved */
const oneLine = (text: string) => normalizeName(text)

export function fullMarksMessage({ className, subject, exam, names }: MessageFacts, words: MessageWords): string {
  return [
    words.greeting, '',
    `${words.className}: ${convertArabicDigits(oneLine(className))}`,
    `${words.subject}: ${convertArabicDigits(oneLine(subject))}`,
    `${words.exam}: ${exam}`, '',
    `${words.names}:`,
    ...names.map((name, i) => `${i + 1}. ${oneLine(name)}`), '',
    words.closing,
  ].map(line).join('\n')
}
