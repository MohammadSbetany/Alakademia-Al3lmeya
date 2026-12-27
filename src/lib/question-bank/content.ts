import { randomInt } from 'node:crypto'
import { cleanText, hasEqualOptions, isBlank, lengthOf, MAX_OPTION, MAX_TEXT } from './text'

export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD'
/** A question as people write it. `correct` is the place 0 to 3 */
export type Content = { text: string; options: string[]; correct: number; difficulty: Difficulty }
export type ContentInput = { text: string; options: string[]; correct: number | null; difficulty: Difficulty }
/** As the database keeps it: each option has a key that never changes its meaning */
export type StoredContent = { text: string; options: string[]; optionKeys: number[]; correctKey: number; difficulty: Difficulty }

/** Message keys */
export type ContentError =
  | 'academics.staleData'
  | `questionBank.${'textRequired' | 'optionsRequired' | 'correctRequired' | 'equalOptions' | 'tooLong'}`

/** The checks of 3.3 in their order, or the cleaned content */
export function checkContent(input: ContentInput): { ok: true; content: Content } | { ok: false; error: ContentError } {
  const text = cleanText(input.text)
  const options = input.options.map(cleanText)
  // PostgreSQL cannot store the first one, and would silently replace the second one
  if ([text, ...options].some((t) => t.includes('\0') || !t.isWellFormed())) return { ok: false, error: 'academics.staleData' }
  if (isBlank(text)) return { ok: false, error: 'questionBank.textRequired' }
  if (options.length !== 4 || options.some(isBlank)) return { ok: false, error: 'questionBank.optionsRequired' }
  if (input.correct === null) return { ok: false, error: 'questionBank.correctRequired' }
  if (hasEqualOptions(options)) return { ok: false, error: 'questionBank.equalOptions' }
  if (lengthOf(text) > MAX_TEXT || options.some((o) => lengthOf(o) > MAX_OPTION)) return { ok: false, error: 'questionBank.tooLong' }
  return { ok: true, content: { text, options, correct: input.correct, difficulty: input.difficulty } }
}

/** Random, so the key says nothing about the place or the correct answer (exam-taking 13.4) */
export function newKeys(): number[] {
  const keys = [1, 2, 3, 4]
  for (let i = 3; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[keys[i], keys[j]] = [keys[j], keys[i]]
  }
  return keys
}

/**
 * 10.6: the keys of the options after an edit. A text that moved to another place takes its key with it.
 * A text that is new takes the key that its place had, or, if that key moved away, one that is free
 */
export function keepKeys(old: Pick<StoredContent, 'options' | 'optionKeys'>, options: string[]): number[] {
  const keys = options.map((o) => old.optionKeys[old.options.indexOf(o)] ?? 0)
  for (let i = 0; i < 4; i++) if (keys[i] === 0 && !keys.includes(old.optionKeys[i])) keys[i] = old.optionKeys[i]
  for (let i = 0; i < 4; i++) if (keys[i] === 0) keys[i] = [1, 2, 3, 4].find((k) => !keys.includes(k))!
  return keys
}

export const store = (c: Content, optionKeys: number[]): StoredContent =>
  ({ text: c.text, options: c.options, optionKeys, correctKey: optionKeys[c.correct], difficulty: c.difficulty })

export const sameTexts = (a: StoredContent, b: StoredContent) =>
  a.text === b.text && a.options.every((o, i) => o === b.options[i])
export const sameContent = (a: StoredContent, b: StoredContent) =>
  sameTexts(a, b) && a.correctKey === b.correctKey && a.difficulty === b.difficulty
