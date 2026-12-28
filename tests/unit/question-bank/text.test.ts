import { describe, expect, it } from 'vitest'
import { cleanText, hasEqualOptions, isBlank, lengthOf, looseText, questionKeys, searchWords } from '@/lib/question-bank'

const OPTIONS = ['سنة', 'فرض', 'مكروهة', 'مباحة']
const keys = (text: string, options = OPTIONS) => questionKeys({ text, options })

describe('cleanText', () => {
  it.each([
    ['shadda, then fatha', '\u0628\u0651\u064E'], ['fatha, then shadda', '\u0628\u064E\u0651'],
    ['Quran marks', '﴿ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ ۝٢﴾ ۞ ۖ ۗ ۩'], ['signs', 'قال ﷺ عن الله ﷻ'],
    ['tabs and double spaces inside', 'أ\tب  ج'], ['lines', 'سطر\n\nسطر ثان'], ['code', '<script>alert(1)</script> & <b>'],
    ['direction marks', '\u200fنص\u200e (abc) \u200f'], ['both forms of é', 'e\u0301 \u00e9'], ['emoji and digits', '😀 ٤٥ 45'],
  ])('keeps every character: %s', (_, text) => expect(cleanText(text)).toBe(text))

  it('removes only spaces and empty lines at both ends', () => {
    expect(cleanText(' \n\t\u00a0 نص  نص \n \n')).toBe('نص  نص')
    expect(cleanText('سطر\r\nسطر')).toBe('سطر\nسطر')
  })
})

describe('isBlank and lengthOf', () => {
  it('finds texts without anything to see', () => {
    for (const text of ['', ' \n\t', '\u00a0', '\u200f\u200e', '\u200b \ufeff']) expect(isBlank(text)).toBe(true)
    for (const text of ['ا', '.', '\u200fا', '۞']) expect(isBlank(text)).toBe(false)
  })
  it('counts characters, not UTF-16 units', () => {
    expect(lengthOf('😀')).toBe(1)
    expect(lengthOf('بَّ')).toBe(3)
  })
})

describe('the same question (3.7)', () => {
  const same = keys('ما حكم النية؟').exactKey
  it.each([
    ['extra spaces', ' ما  حكم\u00a0النية؟ ', OPTIONS], ['another line', 'ما حكم\nالنية؟', OPTIONS],
    ['invisible characters', 'ما \u200fحكم\u200c النية؟\ufeff', OPTIONS], ['options in another order', 'ما حكم النية؟', OPTIONS.toReversed()],
  ])('%s', (_, text, options) => expect(keys(text, options).exactKey).toBe(same))
  it.each([
    ['tashkeel', 'ما حُكم النية؟', OPTIONS], ['tatweel', 'ما حكـم النية؟', OPTIONS], ['hamza', 'أما حكم النية؟', OPTIONS],
    ['punctuation', 'ما حكم النية', OPTIONS], ['another option', 'ما حكم النية؟', ['سُنة', ...OPTIONS.slice(1)]],
  ])('not: %s', (_, text, options) => expect(keys(text, options).exactKey).not.toBe(same))
  it('never mixes the text with an option', () => {
    expect(keys('أ', ['ب', 'ج', 'د', 'هـ']).exactKey).not.toBe(keys('ب', ['أ', 'ج', 'د', 'هـ']).exactKey)
    expect(keys('ن', ['أ ب', 'ج', 'د', 'هـ']).exactKey).not.toBe(keys('ن', ['أ', 'ب ج', 'د', 'هـ']).exactKey)
  })
})

describe('a similar question (3.8)', () => {
  const similar = keys('ما أحكام النية؟').similarKey
  it.each([
    ['tashkeel', 'مَا أَحْكَامُ النِّيَّةِ؟'], ['tatweel and spaces', 'ما أحكـــام  النيـة ؟'], ['forms of hamza', 'ما احكام النية؟'],
    ['hamza as a mark', 'ما ا\u0654حكام النية؟'], ['letters copied from a PDF', 'ﻣﺎ ﺃﺣﻜﺎم النية؟'],
  ])('%s', (_, text) => expect(keys(text).similarKey).toBe(similar))
  it('looks only at the text, and another word is another question', () => {
    expect(keys('ما أحكام النية؟', ['1', '2', '3', '4']).similarKey).toBe(similar)
    expect(keys('ما أحكام الصلاة؟').similarKey).not.toBe(similar)
  })
})

describe('search (2.5)', () => {
  const finds = (query: string, text: string) => searchWords(query).every((word) => keys(text).searchText.includes(word))
  it.each([
    ['tashkeel in the text', 'النية', 'مَا حُكْمُ النِّيَّةِ'], ['tashkeel in the search', 'النِّيَّة', 'حكم النية'],
    ['Quran spelling', 'الكتب', 'أَسۡمَاءُ ٱلۡكُتُبِ'], ['tatweel', 'كتاب', 'كتـــاب'], ['hamza', 'الإجابة', 'الاجابة'], ['madda', 'اية', 'آية'],
    ['ه in place of ة', 'الصلاه', 'حكم الصلاة'], ['ي in place of ى', 'الي', 'إلى'], ['ئ and ؤ', 'سوال رايد', 'سؤال رائد'],
    ['Arabic digits', '12', 'الآية ١٢'], ['Latin digits', '١٢', 'الآية 12'], ['Persian digits', '۱۲', 'الآية 12'],
    ['words in another order and extra spaces', '  النية   حكم ', 'ما حكم النية؟'], ['an option', 'مكروهة', 'ما'], ['Latin letters', 'ABC', 'abc'],
  ])('%s', (_, query, text) => expect(finds(query, text)).toBe(true))
  it('does not find other words', () => expect(finds('حكم الزكاة', 'ما حكم النية؟')).toBe(false))
  it('has no word for an empty search, no word twice, and at most 10', () => {
    for (const query of ['', '  ', '\u200f', 'ـــ']) expect(searchWords(query)).toEqual([])
    expect(searchWords('النية النيّة النيه')).toEqual(['النيه'])
    expect(searchWords(Array.from({ length: 30 }, (_, i) => `w${i}`).join(' '))).toHaveLength(10)
  })
  it('keeps % and _ as normal characters', () => expect(looseText('100% a_b')).toBe('100% a_b'))
})

it('options that differ only in tashkeel are different (3.4)', () => {
  expect(hasEqualOptions(['مَلِك', 'مَلَك', 'ملك', 'مالك'])).toBe(false)
  expect(hasEqualOptions(['سنة', 'فرض', ' سنة\u200f', 'مباحة'])).toBe(true)
})
