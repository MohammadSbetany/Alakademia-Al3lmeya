import { cleanText, hasEqualOptions, IGNORED, isBlank, lengthOf, MAX_OPTION, MAX_TEXT, type Difficulty } from '@/lib/question-bank'
import type { Line } from './read-docx'

export type Letter = 0 | 1 | 2 | 3
export type FileProblem =
  | { code: 'noText' | 'notFourOptions' | 'equalOptions' | 'noAnswer' | 'answerNotOneLetter' | 'severalAnswers'
      | 'badDifficulty' | 'tooLong' | 'object' | 'unreadable' }
  | { code: 'letterTwice' | 'optionEmpty'; letter: Letter }
export type FileNote = 'similar' | 'marked' | 'sideText'

export type FileQuestion = {
  kind: 'question'
  number: number
  text: string
  /** As in the file, also when there are not four */
  options: { letter: Letter | null; text: string }[]
  correct: Letter | null
  difficulty: Difficulty
  problems: FileProblem[]
  notes: FileNote[]
}
/** 5.10, or a table or image that stands alone */
export type FileOther = { kind: 'other'; text: string; object: boolean }
export type FileItem = FileQuestion | FileOther

// ---------------------------------------------------------------- The parts of 5.2

const HEAD = 300
/** The beginning of a line without tashkeel, tatweel and direction marks (5.3), and where each character stood */
function headOf(text: string): { plain: string; end: (length: number) => number } {
  const head = text.slice(0, HEAD) // The parts stand at the beginning. So very long lines stay fast
  let plain = ''
  const places: number[] = []
  for (let i = 0; i < head.length; i++) if (!IGNORED.test(head[i])) { plain += head[i]; places.push(i) }
  // Ignored signs behind the part belong to the text and stay there
  return { plain, end: (length) => (length === 0 ? 0 : places[length - 1] + 1) }
}

// No pattern has two neighbours that can match the same character, so none of them can become slow.
// Word itself replaces a typed "-" between two spaces with a longer dash
const END = '[).:\\-\\u2010-\\u2015]'
const LETTER = '[أابجد]'
const DIGIT = '[0-9٠-٩۰-۹]'
const OPTION = new RegExp(`^\\s*(?:\\(\\s*(${LETTER})\\s*\\)|(${LETTER})\\s*${END})`)
/** A fifth or sixth option. Without this it would silently become a part of the fourth */
const FIFTH_OPTION = new RegExp(`^\\s*(?:\\(\\s*[هو]\\s*\\)|[هو]\\s*${END})`)
const ANSWER = new RegExp('^\\s*ال[إأا]جاب[ةه](?:\\s+الصحيح[ةه])?\\s*[:\\-\\u2010-\\u2015](.*)$', 's')
const ANSWER_VALUE = new RegExp(`^\\(?\\s*(${LETTER})\\s*${END}?$`)
const DIFFICULTY = new RegExp('^\\s*الصعوب[ةه]\\s*[:\\-\\u2010-\\u2015](.*)$', 's')
const DIFFICULTIES: [RegExp, Difficulty][] = [
  [/^سهل[ةه]?\.?$/, 'EASY'], [/^متوسط[ةه]?\.?$/, 'MEDIUM'], [/^صعب[ةه]?\.?$/, 'HARD'],
]
/** 5.5. Not "1.5": a digit directly behind it belongs to the text */
const NUMBER = new RegExp(`^\\s*(?:س\\s*)?${DIGIT}{1,4}\\s*${END}(?!${DIGIT})`)

const letterOf = (sign: string): Letter => Math.max(0, 'ابجد'.indexOf(sign)) as Letter

function withoutNumber(text: string): string {
  const { plain, end } = headOf(text)
  const found = NUMBER.exec(plain)
  return found ? text.slice(end(found[0].length)).trimStart() : text
}

type Part =
  | { kind: 'blank' } | { kind: 'text' }
  | { kind: 'fifth'; text: string } // Only directly after other options
  | { kind: 'option'; letter: Letter | null; text: string } // null: another letter
  | { kind: 'auto'; text: string } // Lettered by Word: the letter follows from the place
  | { kind: 'answer'; value: string } | { kind: 'difficulty'; value: string }

export function partOf(line: Pick<Line, 'text' | 'auto' | 'object'>): Part {
  const { text } = line
  if (isBlank(text)) return line.object ? { kind: 'text' } : { kind: 'blank' }
  const { plain, end } = headOf(text)
  // Something behind the head must not disappear: with the dots the value is wrong
  const value = (found: string) => (text.trimEnd().length > HEAD ? `${found.trim()}…` : found.trim())
  const answer = ANSWER.exec(plain)
  if (answer) return { kind: 'answer', value: value(answer[1]) }
  const difficulty = DIFFICULTY.exec(plain)
  if (difficulty) return { kind: 'difficulty', value: value(difficulty[1]) }
  const option = OPTION.exec(plain)
  if (option) return { kind: 'option', letter: letterOf(option[1] ?? option[2]), text: text.slice(end(option[0].length)) }
  if (line.auto === 'letter') return { kind: 'auto', text }
  if (line.auto === 'otherLetter') return { kind: 'option', letter: null, text }
  const fifth = FIFTH_OPTION.exec(plain)
  return fifth ? { kind: 'fifth', text: text.slice(end(fifth[0].length)) } : { kind: 'text' }
}

// ---------------------------------------------------------------- Lines to questions

/** Lets the server answer other requests during a big file */
export const breathe = () => new Promise<void>((resolve) => setImmediate(resolve))

type Draft = {
  text: string[]; options: { letter: Letter | null; lines: string[] }[]
  answers: string[]; difficulties: string[]
  object: boolean; unreadable: boolean; marked: boolean; sideText: boolean
}
const newDraft = (): Draft => ({
  text: [], options: [], answers: [], difficulties: [], object: false, unreadable: false, marked: false, sideText: false,
})

export async function parseQuestions(lines: Line[]): Promise<FileItem[]> {
  const items: FileItem[] = []

  let draft: Draft | null = null
  let blank = true // An empty line, or the start of the file, is directly before this line
  let noteNext = false
  let objectBefore = false // A table or image directly before this line
  let number = 0

  const finish = () => {
    if (draft) items.push(toQuestion(draft, ++number))
    draft = null
  }
  const start = () => {
    finish()
    draft = newDraft()
    draft.sideText = noteNext
    draft.object = objectBefore
    if (objectBefore) items.pop() // Shown with the question instead of alone
    noteNext = objectBefore = false
    return draft
  }

  for (const [index, line] of lines.entries()) {
    if (index % 500 === 499) await breathe()
    let part = partOf(line)
    if (part.kind === 'fifth') {
      const after = draft as Draft | null
      const isOption = after && after.options.length > 0 && after.answers.length + after.difficulties.length === 0
      part = isOption ? { kind: 'option', letter: null, text: part.text } : { kind: 'text' }
    }
    if (part.kind === 'blank') { blank = true; objectBefore = false; continue }

    const onlyObject = line.object && isBlank(line.text)
    if (onlyObject) {
      const current = draft as Draft | null
      const finished = current && current.answers.length + current.difficulties.length > 0
      // Inside a question, or directly behind it
      if (current && !(finished && blank)) current.object = true
      // It can also stand directly before the next question
      if (!current || finished) { items.push({ kind: 'other', text: '', object: true }); objectBefore = true }
      if (finished) { const other = items.pop()!; finish(); items.push(other) }
      blank = false
      continue
    }

    let current = draft as Draft | null
    const ended = current !== null && current.answers.length + current.difficulties.length > 0
    if (part.kind === 'text') {
      if (!current || ended || (blank && current.options.length > 0)) current = start()
      else if (blank && current.options.length === 0 && current.text.length > 0) {
        // 5.10: the text before the empty line belongs to no question
        const text = cleanText(current.text.join('\n')) // Empty when the line was only a number, such as "12."
        if (text) items.push({ kind: 'other', text: shown(text, MAX_TEXT), object: current.object })
        noteNext = text !== ''
        draft = null
        current = start()
      }
    } else if (part.kind === 'option' || part.kind === 'auto') {
      if (!current || ended) current = start()
    } else if (!current) current = start()

    if (line.object) current.object = true
    if (line.unreadable) current.unreadable = true
    if (line.marked) current.marked = true
    if (line.sideText) current.sideText = true
    blank = false
    objectBefore = false

    if (part.kind === 'answer') current.answers.push(part.value)
    else if (part.kind === 'difficulty') current.difficulties.push(part.value)
    else if (part.kind === 'option') current.options.push({ letter: part.letter, lines: [part.text] })
    else if (part.kind === 'auto') {
      const place = current.options.length
      current.options.push({ letter: place < 4 ? (place as Letter) : null, lines: [part.text] })
    } else if (current.options.length > 0) current.options.at(-1)!.lines.push(line.text)
    else current.text.push(current.text.length === 0 ? withoutNumber(line.text) : line.text)
  }
  finish()
  return items
}

/** A text that is too long is only shown, never imported. So the preview stays small */
const shown = (text: string, max: number) => (lengthOf(text) > max ? `${text.slice(0, max).toWellFormed()}…` : text)
/** More options than this are one error, and nobody needs to see all of them */
const SHOWN_OPTIONS = 12

function toQuestion(d: Draft, number: number): FileQuestion {
  const problems: FileProblem[] = []
  const text = cleanText(d.text.join('\n'))
  const options = d.options.map((o) => ({ letter: o.letter, text: cleanText(o.lines.join('\n')) }))

  if (d.object) problems.push({ code: 'object' })
  if (d.unreadable) problems.push({ code: 'unreadable' })
  if (isBlank(text)) problems.push({ code: 'noText' })
  const seen = new Set<Letter>()
  const twice = new Set<Letter>()
  for (const { letter } of options) if (letter !== null) (seen.has(letter) ? twice : seen).add(letter)
  for (const letter of twice) problems.push({ code: 'letterTwice', letter })
  if (twice.size === 0 && (options.length !== 4 || seen.size !== 4)) problems.push({ code: 'notFourOptions' })
  for (const o of options) if (o.letter !== null && isBlank(o.text)) problems.push({ code: 'optionEmpty', letter: o.letter })
  const filled = options.map((o) => o.text).filter((t) => !isBlank(t))
  if (hasEqualOptions(filled)) problems.push({ code: 'equalOptions' })

  let correct: Letter | null = null
  if (d.answers.length > 1) problems.push({ code: 'severalAnswers' })
  else if (d.answers.length === 0 || d.answers[0] === '') problems.push({ code: 'noAnswer' })
  else {
    const found = ANSWER_VALUE.exec(d.answers[0])
    if (found) correct = letterOf(found[1])
    else problems.push({ code: 'answerNotOneLetter' })
  }

  let difficulty: Difficulty = 'MEDIUM'
  const values = d.difficulties.filter(Boolean)
  if (values.length > 0) {
    const found = DIFFICULTIES.find(([pattern]) => pattern.test(values[0]))
    if (found && values.length === 1) difficulty = found[1]
    else problems.push({ code: 'badDifficulty' })
  }
  if (lengthOf(text) > MAX_TEXT || options.some((o) => lengthOf(o.text) > MAX_OPTION)) problems.push({ code: 'tooLong' })

  const notes: FileNote[] = []
  if (d.marked) notes.push('marked')
  if (d.sideText) notes.push('sideText')
  // The order in the bank is always أ, ب, ج, د
  options.sort((a, b) => (a.letter ?? 9) - (b.letter ?? 9))
  return {
    kind: 'question', number, text: shown(text, MAX_TEXT),
    options: options.slice(0, SHOWN_OPTIONS).map((o) => ({ letter: o.letter, text: shown(o.text, MAX_OPTION) })),
    correct, difficulty, problems, notes,
  }
}
