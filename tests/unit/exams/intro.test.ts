import { describe, expect, it } from 'vitest'
import { checkIntro, isComplete, type IntroContent } from '@/lib/exams/intro-rules'

const open: IntroContent = { type: 'OPEN', text: 'رقم الغرفة', boxes: [], required: true }
const terms: IntroContent = { type: 'CHECKBOXES', text: 'الشروط', boxes: ['قرأت الشروط وأوافق عليها'], required: true }

describe('checkIntro (16.4)', () => {
  it.each<[string, IntroContent, string]>([
    ['no text', { ...open, text: '' }, 'questionBank.textRequired'],
    ['a text that nobody sees', { ...terms, text: ' \n\u200f', boxes: [] }, 'questionBank.textRequired'],
    ['no box', { ...terms, boxes: [] }, 'examIntro.boxRequired'],
    ['an empty box', { ...terms, boxes: ['أوافق', ' '] }, 'examIntro.boxRequired'],
    ['a long text', { ...open, text: 'ا'.repeat(2001) }, 'questionBank.tooLong'],
    ['a long box', { ...terms, boxes: ['ا'.repeat(501)] }, 'questionBank.tooLong'],
    ['11 boxes', { ...terms, boxes: Array(11).fill('أوافق') }, 'academics.staleData'],
    ['a sign that the database cannot store', { ...open, text: 'a\0' }, 'academics.staleData'],
  ])('refuses %s', (_case, input, error) => {
    expect(checkIntro(input)).toEqual({ ok: false, error })
  })

  it('accepts everything up to the limits, cleaned', () => {
    const full = { ...terms, text: 'ا'.repeat(2000), boxes: Array(10).fill('😀'.repeat(500)) }
    expect(checkIntro(full)).toEqual({ ok: true, content: full })
    expect(checkIntro({ ...open, text: ' سطر\r\nآخر ', boxes: ['بقي من نوع آخر'] })).toEqual({ ok: true, content: { ...open, text: 'سطر\nآخر' } })
  })
})

describe('isComplete (16.3)', () => {
  const three = { ...terms, boxes: ['أ', 'ب', 'ج'] }
  it.each<[string, IntroContent, { text?: string; boxes?: number[] }, boolean]>([
    ['a text', open, { text: '12' }, true],
    ['only spaces', open, { text: ' \n\u200f' }, false],
    ['boxes for an open question', open, { boxes: [0] }, false],
    ['the one box', terms, { boxes: [0] }, true],
    ['the one box is not ticked', terms, {}, false],
    ['a text for a box', terms, { text: 'أوافق' }, false],
    ['a box that does not exist', terms, { boxes: [1] }, false],
    ['one of several boxes', three, { boxes: [2] }, true],
    ['none of several boxes', three, {}, false],
    ['no answer to an optional question', { ...open, required: false }, {}, true],
    ['no box of an optional question', { ...three, required: false }, {}, true],
  ])('%s', (_case, question, { text = '', boxes = [] }, complete) => {
    expect(isComplete(question, { text, boxes })).toBe(complete)
  })
})
