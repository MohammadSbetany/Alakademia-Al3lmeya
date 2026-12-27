import type { Answer } from '@/lib/db/queries/ready-results'
import { needsQuranFont } from '@/lib/question-bank/font'

// Pure. What the template answers.typ gets. It has only what a student may see after the release (4.4)

export type AnswersFacts = {
  title: string
  facts: [label: string, value: string][]
  /** 4.3 */
  note: string | null
  /** The day on which the file is made: this kind of file needs a date */
  day: string
  questions: Answer[]
}
/** The fixed words, from ar.ts. `letters`: of the options, in their order */
export type AnswersWords = { academy: string; correct: string; page: string; letters: string[] }

type Shown = { ltr: boolean; lines: string[] }
type ShownOption = { letter: string; text: Shown }
type ShownQuestion = { number: number; quran: boolean; text: Shown; options: ShownOption[]; answer: ShownOption }
export type AnswersData = AnswersWords & Omit<AnswersFacts, 'questions'> & { questions: ShownQuestion[] }

const FIRST_LETTER = /[\p{L}\u200E\u200F\u061C]/u
const RIGHT_TO_LEFT = /[\u0590-\u08FF\u200F\uFB1D-\uFDFF\uFE70-\uFEFF]/
/** As dir="auto" on the pages of the site: the first letter decides, and a text without a letter runs from left to right */
function runsLeftToRight(text: string): boolean {
  const first = FIRST_LETTER.exec(text)?.[0]
  return !first || !RIGHT_TO_LEFT.test(first)
}

/** Control characters and the mark U+FEFF have no shape at all, and this kind of file must not have them */
const SHAPELESS = /(?!\t)[\p{Cc}\uFEFF]/gu
const LINE_END = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/
const MAX_WORD = 20
const LONG_WORD = /\S{21,}/g
/** A place where the line may break. The two joiners keep Arabic letters joined there */
const BREAK = '\u200D\u200B\u200D'
const letters = new Intl.Segmenter('ar', { granularity: 'grapheme' })

/**
 * As wrap-anywhere on the pages of the site: a word that is longer than a line may break. The compiler breaks only
 * between words, and the rest would lie outside of the page. No Arabic word has so many letters
 */
const breakable = (line: string) => line.replace(SHAPELESS, '').replace(LONG_WORD, (word) => {
  const signs = Array.from(letters.segment(word), ({ segment }) => segment)
  return signs.map((sign, i) => (i > 0 && i % MAX_WORD === 0 ? BREAK + sign : sign)).join('')
})

const shown = (text: string): Shown => ({ ltr: runsLeftToRight(text), lines: text.split(LINE_END).map(breakable) })

export function answersData({ questions, facts, ...rest }: AnswersFacts, words: AnswersWords): AnswersData {
  return {
    ...words, ...rest,
    facts: facts.map(([label, value]) => [label, breakable(value)]),
    questions: questions.map(({ text, options, correct }, i) => {
      const all = options.map((option, at) => ({ letter: words.letters[at], text: shown(option) }))
      return { number: i + 1, quran: needsQuranFont([text, ...options]), text: shown(text), options: all, answer: all[correct] }
    }),
  }
}
