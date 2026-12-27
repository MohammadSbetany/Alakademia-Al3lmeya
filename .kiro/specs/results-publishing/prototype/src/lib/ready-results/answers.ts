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
  questions: { number: number; quran: boolean; text: Shown; options: { letter: string; text: Shown }[]; answer: { letter: string; text: Shown } }[]
}

const RTL = /[\u0590-\u08FF\u200F\uFB1D-\uFDFF\uFE70-\uFEFF]/
/** As dir="auto" on the pages of the site: the first letter decides, and a text without a letter runs from left to right */
const runsLeftToRight = (text: string) => { const first = /[\p{L}\u200E\u200F\u061C]/u.exec(text)?.[0]; return !first || !RTL.test(first) }
const shown = (text: string): Shown => ({ ltr: runsLeftToRight(text), lines: text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/).map(breakable) })

/**
 * As wrap-anywhere on the pages of the site: a word that is longer than a line may break. The compiler breaks only between words,
 * and the rest would lie outside of the page. No Arabic word has so many letters. The two joiners keep the letters joined at the break.
 * Other control characters have no shape at all, so they are left out
 */
const MAX_WORD = 20
const letters = new Intl.Segmenter('ar', { granularity: 'grapheme' })
const breakable = (line: string) => line.replace(/[^\P{Cc}\t]/gu, '').replace(/\S{21,}/g, (word) => {
  const parts = [...letters.segment(word)].map((l) => l.segment)
  return Array.from({ length: Math.ceil(parts.length / MAX_WORD) }, (_, i) => parts.slice(i * MAX_WORD, (i + 1) * MAX_WORD).join('')).join('\u200D\u200B\u200D')
})

export function answersData({ questions, facts, ...rest }: AnswersFacts, words: AnswersWords): AnswersData {
  return {
    ...words, ...rest, facts: facts.map(([label, value]) => [label, breakable(value)]),
    questions: questions.map(({ text, options, correct }, i) => {
      const all = [text, ...options], option = (o: string, at: number) => ({ letter: words.letters[at], text: shown(o) })
      return {
        number: i + 1, quran: needsQuranFont(all),
        text: shown(text), options: options.map(option), answer: option(options[correct], correct),
      }
    }),
  }
}
