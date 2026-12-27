import { downloadName } from '@/lib/books/delivery'
import type { ReadyType } from '@/lib/db/queries/ready-results'
import { messages } from '@/lib/i18n'

/** 4.10. downloadName cuts after 100 characters, so a long subject is cut first and the type stays in the name */
export const answersFileName = ({ subject, type, year }: { subject: string; type: ReadyType; year: string }) =>
  downloadName(`${[...subject].slice(0, 80).join('').trim()} - ${messages.exams.type[type]}`, year)
