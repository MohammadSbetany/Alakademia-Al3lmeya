import { messages } from '@/lib/i18n'
import { answersData } from './answers'
import { answersPdf } from './answers-pdf'

/** The program ends itself above this. With less free memory, the system stops it, or PostgreSQL, or the site */
export const ANSWERS_MEMORY = 2_000_000_000

/** For `npm run check:deployment`: makes a file with one made-up question on this computer, and keeps nothing. Throws when it does not work */
export async function checkAnswersPdf(): Promise<void> {
  const { pdf } = messages.readyResults
  const letters = Object.values(messages.examTaking.letters)
  const data = answersData(
    { title: pdf.answers, facts: [], note: null, day: '2027-01-01', questions: [{ text: pdf.subject, options: letters, correct: 0 }] },
    { academy: messages.app.name, correct: pdf.correct, page: pdf.page, letters },
  )
  const made = await answersPdf(data)
  if (made === 'BUSY' || !('bytes' in made)) throw new Error('The answers PDF could not be made')
}
