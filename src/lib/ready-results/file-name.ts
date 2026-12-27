import { downloadName } from '@/lib/books'
import type { ReadyType } from '@/lib/db/queries/ready-results'
import { messages } from '@/lib/i18n'

/** downloadName() cuts after 100 characters. A long subject is cut first, so the type stays in the name */
const MAX_SUBJECT = 80

/** 4.10 */
export function answersFileName({ subject, type, year }: { subject: string; type: ReadyType; year: string }): string {
  const short = [...subject].slice(0, MAX_SUBJECT).join('').trim()
  return downloadName(`${short} - ${messages.exams.type[type]}`, year)
}
