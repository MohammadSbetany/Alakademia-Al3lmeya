import { describe, expect, it } from 'vitest'
import {
  checkContent, keepKeys, newKeys, sameContent, sameTexts, store, type ContentInput, type StoredContent,
} from '@/lib/question-bank'

const INPUT: ContentInput = { text: 'ما حكم النية؟', options: ['سنة', 'فرض', 'مكروهة', 'مباحة'], correct: 1, difficulty: 'MEDIUM' }
const check = (change: Partial<ContentInput>) => {
  const result = checkContent({ ...INPUT, ...change })
  return result.ok ? 'ok' : result.error
}
const withOption = (text: string) => ({ options: [text, 'فرض', 'مكروهة', 'مباحة'] })

describe('checkContent (3.3)', () => {
  it('gives back the texts exactly, without spaces at both ends', () => {
    const text = 'بِّ بَّ ﴿الٓمٓ﴾\t<script>\nسطر'
    expect(checkContent({ ...INPUT, text: ` \n${text}\n `, ...withOption(' سُنّة ') })).toEqual({
      ok: true, content: { text, options: ['سُنّة', 'فرض', 'مكروهة', 'مباحة'], correct: 1, difficulty: 'MEDIUM' },
    })
  })
  it.each<[string, Partial<ContentInput>, string]>([
    ['no text', { text: ' \n\u200f' }, 'questionBank.textRequired'],
    ['an empty option', withOption('\u200b '), 'questionBank.optionsRequired'],
    ['three options', { options: ['أ', 'ب', 'ج'] }, 'questionBank.optionsRequired'],
    ['five options', { options: ['1', '2', '3', '4', '5'] }, 'questionBank.optionsRequired'],
    ['no correct answer', { correct: null }, 'questionBank.correctRequired'],
    ['equal options', withOption(' فرض\u200f'), 'questionBank.equalOptions'],
    ['tashkeel makes options different', withOption('فَرض'), 'ok'],
    ['text of 2,000', { text: 'ا'.repeat(2000) }, 'ok'],
    ['text of 2,001', { text: 'ا'.repeat(2001) }, 'questionBank.tooLong'],
    ['2,000 emoji', { text: '😀'.repeat(2000) }, 'ok'],
    ['spaces at the end do not count', { text: `${'ا'.repeat(2000)}  \n` }, 'ok'],
    ['option of 500', withOption('ا'.repeat(500)), 'ok'],
    ['option of 501', withOption('ا'.repeat(501)), 'questionBank.tooLong'],
    ['U+0000 in the text', { text: 'ا\0ب' }, 'academics.staleData'],
    ['half a surrogate in an option', withOption('ا\ud83d'), 'academics.staleData'],
    ['first error first', { text: '', options: ['', '', '', ''], correct: null }, 'questionBank.textRequired'],
  ])('%s', (_, change, expected) => expect(check(change)).toBe(expected))
})

describe('option keys (10.6)', () => {
  it('are 1 to 4 in every possible order', () => {
    const orders = new Set(Array.from({ length: 2000 }, () => newKeys().join('')))
    expect(orders.size).toBe(24)
    for (const order of orders) expect([...order].sort().join('')).toBe('1234')
  })

  const old = { options: ['a', 'b', 'c', 'd'], optionKeys: [3, 1, 4, 2] }
  it.each<[string, string[], number[]]>([
    ['nothing changed', ['a', 'b', 'c', 'd'], [3, 1, 4, 2]],
    ['a new text takes the key of its place', ['a', 'x', 'c', 'd'], [3, 1, 4, 2]],
    ['swapped texts take their keys along', ['b', 'a', 'c', 'd'], [1, 3, 4, 2]],
    ['moved, and a new text on the old place', ['b', 'x', 'c', 'd'], [1, 3, 4, 2]],
    ['moved in a circle', ['d', 'a', 'b', 'c'], [2, 3, 1, 4]],
    ['all new', ['w', 'x', 'y', 'z'], [3, 1, 4, 2]],
    ['one moved, two new', ['x', 'a', 'y', 'd'], [1, 3, 4, 2]],
  ])('%s', (_, options, expected) => expect(keepKeys(old, options)).toEqual(expected))
  it('always gives four different keys', () => {
    const texts = ['a', 'b', 'c', 'd', 'w', 'x', 'y', 'z']
    for (const a of texts) for (const b of texts) for (const c of texts) for (const d of texts) {
      if (new Set([a, b, c, d]).size === 4) expect(keepKeys(old, [a, b, c, d]).toSorted()).toEqual([1, 2, 3, 4])
    }
  })
})

it('stores the key of the correct option, and compares two contents', () => {
  const content = { text: 'x', options: ['a', 'b', 'c', 'd'], correct: 2, difficulty: 'HARD' as const }
  const stored = store(content, [3, 1, 4, 2])
  expect(stored).toEqual({ text: 'x', options: ['a', 'b', 'c', 'd'], optionKeys: [3, 1, 4, 2], correctKey: 4, difficulty: 'HARD' })
  const change = (c: Partial<StoredContent>) => ({ ...stored, ...c })
  expect(sameContent(stored, change({}))).toBe(true)
  expect(sameContent(stored, change({ correctKey: 1 }))).toBe(false)
  expect(sameContent(stored, change({ difficulty: 'EASY' }))).toBe(false)
  expect(sameTexts(stored, change({ correctKey: 1, difficulty: 'EASY' }))).toBe(true)
  expect(sameTexts(stored, change({ options: ['b', 'a', 'c', 'd'] }))).toBe(false)
  expect(sameTexts(stored, change({ text: 'y' }))).toBe(false)
})
