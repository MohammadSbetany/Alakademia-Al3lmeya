import { createHash } from 'node:crypto'
import { foldText } from '@/lib/arabic'

/** Spaces and lines of any kind are \s. These signs have no shape at all */
const INVISIBLE = '\\u00AD\\u034F\\u061C\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2069\\uFE00-\\uFE0F\\uFEFF'
const invisible = new RegExp(`[${INVISIBLE}]`, 'gu')
/** Every combining mark: tashkeel, dagger alef, Quran marks. Then the Quran signs that are no combining marks, and tatweel */
const MARKS = '\\p{M}\\u0640\\u06DD\\u06DE\\u06E5\\u06E6\\u06E9'
const marks = new RegExp(`[${MARKS}]`, 'gu')

/** What the parts of a Word file may contain between their letters (5.3) */
export const IGNORED = new RegExp(`[${MARKS}${INVISIBLE}]`, 'u')

/** The text without what 3.5 removes, and with one kind of line break. Nothing else ever changes a stored text */
export const cleanText = (text: string): string => text.replaceAll('\r\n', '\n').trim()

/** True for a text without anything to see, for example only spaces and direction marks */
export const isBlank = (text: string): boolean => text.replace(invisible, '').trim() === ''

/** For 3.7: only extra spaces and invisible characters do not count */
const exact = (text: string): string => text.replace(invisible, '').replace(/\s+/gu, ' ').trim()

/** Only for 3.8: the saved keys were made with it, so it stays as it is. NFKC also turns letters that were copied from a PDF into normal ones, and U+0627 U+0654 into one sign */
export const looseText = (text: string): string =>
  text.normalize('NFKC').replace(invisible, '').replace(marks, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .toLowerCase().replace(/\s+/gu, ' ').trim()

const hash = (value: string): string => createHash('sha256').update(value).digest('hex')

export type QuestionTexts = { text: string; options: readonly string[] }
export type QuestionKeys = { exactKey: string; similarKey: string; searchText: string }

/** The one place that calculates the three columns for duplicates and the search */
export function questionKeys({ text, options }: QuestionTexts): QuestionKeys {
  return {
    exactKey: hash(JSON.stringify([exact(text), ...options.map(exact).sort()])),
    similarKey: hash(looseText(text).replaceAll(' ', '')),
    searchText: [text, ...options].map(foldText).join('\n'),
  }
}

/** Every word must be found somewhere. Empty: no search */
export const searchWords = (query: string): string[] =>
  [...new Set(foldText(query).split(' ').filter(Boolean))].slice(0, 10)

/** 3.4 and 3.3: options that look the same. Tashkeel makes a difference */
export const hasEqualOptions = (options: readonly string[]): boolean => new Set(options.map(exact)).size < options.length

/** Characters as people count them in the database: code points, not UTF-16 units */
export function lengthOf(text: string): number {
  let length = 0
  for (const _ of text) length += 1 // Without an array, because a text of a file can be very long
  return length
}

export const MAX_TEXT = 2000
export const MAX_OPTION = 500
