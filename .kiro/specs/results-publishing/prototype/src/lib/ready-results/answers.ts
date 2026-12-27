import { needsQuranFont } from '@/lib/question-bank/font'

// Pure. What the template answers.typ gets. Only what a student may see after the release (4.4)

export type AnswersQuestion = { text: string; options: string[]; /** Place of the correct option, from 0 */ correct: number }
export type AnswersFacts = {
  title: string; facts: [label: string, value: string][]; note: string | null
  /** The day on which the file is made: the file type asks for a date */
  day: string
  questions: AnswersQuestion[]
}
export type AnswersWords = { academy: string; correct: string; page: string; letters: string[] }

type Shown = { ltr: boolean; lines: string[] }
export type AnswersData = AnswersWords & Omit<AnswersFacts, 'questions'> & {
  questions: { number: number; quran: boolean; long: boolean; text: Shown; options: { letter: string; text: Shown }[]; answer: { letter: string; text: Shown } }[]
}

const RTL = /[\u0590-\u08FF\u200F\uFB1D-\uFDFF\uFE70-\uFEFF]/
/** As dir="auto" on the pages of the site: the first letter decides, and a text without a letter runs from left to right */
const runsLeftToRight = (text: string) => { const first = /[\p{L}\u200E\u200F\u061C]/u.exec(text)?.[0]; return !first || !RTL.test(first) }
const shown = (text: string): Shown => ({ ltr: runsLeftToRight(text), lines: text.split(/\r\n|[\n\r\u2028\u2029]/) })

/** Fewer characters always fit on one page, so only longer questions are measured */
const MAY_NOT_FIT = 700

export function answersData({ questions, ...facts }: AnswersFacts, words: AnswersWords): AnswersData {
  return {
    ...words, ...facts,
    questions: questions.map(({ text, options, correct }, i) => {
      const all = [text, ...options], option = (o: string, at: number) => ({ letter: words.letters[at], text: shown(o) })
      return {
        number: i + 1, quran: needsQuranFont(all), long: all.join('').length > MAY_NOT_FIT || all.join('\n').split('\n').length > 15,
        text: shown(text), options: options.map(option), answer: option(options[correct], correct),
      }
    }),
  }
}
