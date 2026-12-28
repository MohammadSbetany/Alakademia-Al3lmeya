import { describe, expect, it } from 'vitest'
import { convertArabicDigits, normalizeIdNumber, normalizeName, normalizePhoneNumber } from '@/lib/security'

const PHONE = '0599123456'

describe('convertArabicDigits', () => {
  it('converts every digit and keeps the rest', () => {
    expect(convertArabicDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789')
    expect(convertArabicDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789')
    expect(convertArabicDigits('+٩٧٠ 59-أ')).toBe('+970 59-أ')
  })

  it('changes nothing next to the digits in Unicode, and keeps the length', () => {
    const others = '\u065f\u066a\u066b\u066c\u06ef\u06fa१२３'
    expect(convertArabicDigits(others)).toBe(others)
    expect(convertArabicDigits('٠a۹ب').length).toBe(4)
  })
})

describe('normalizeName', () => {
  it('leaves one space between the words, and removes hidden signs', () => {
    expect(normalizeName(' \u202bعبد\u00a0 \n الله\u202c\0\t')).toBe('عبد الله')
    expect(normalizeName(' \u200f\n')).toBe('')
    // Half of a character: the database would refuse the whole text
    expect(normalizeName('فقه\ud83d \udca1')).toBe('فقه')
    expect(normalizeName('فقه 💡')).toBe('فقه 💡')
  })

  it('removes every sign without a shape, also inside a word and when Unicode calls it a letter', () => {
    // Soft hyphen, joiners of marks and words, fillers that count as letters, invisible operators, marks beside a text, tags
    const hidden = ['\u00ad', '\u034f', '\u115f', '\u1160', '\u180e', '\u2060', '\u2061', '\u2064', '\u206a', '\u3164', '\uffa0', '\ufff9', '\u{e0001}', '\u{e0061}']
    for (const sign of hidden) {
      expect(normalizeName(`مح${sign}مد`), sign.codePointAt(0)!.toString(16)).toBe('محمد')
      expect(normalizeName(sign), sign.codePointAt(0)!.toString(16)).toBe('')
    }
    // An empty Braille sign looks like a space
    expect(normalizeName('عبد\u2800الله\u2800')).toBe('عبد الله')
  })

  it('keeps the two joiners inside a word, which Persian words and some emoji need', () => {
    expect(normalizeName('می\u200cخواهم')).toBe('می\u200cخواهم')
    expect(normalizeName('👨\u200d👩\u200d👧')).toBe('👨\u200d👩\u200d👧')
    expect(normalizeName('\u200c\u200d')).toBe('')
    expect(normalizeName('\u200c\u200dمی\u200c\u200dخواهم\u200d\u200c \u200c')).toBe('می\u200c\u200dخواهم')
  })

  it('stays fast with a long row of joiners inside a word', () => {
    const start = performance.now()
    const word = `a${'\u200c'.repeat(100_000)}b`
    expect(normalizeName(word)).toBe(word)
    // It was 8 seconds, in which the server answered nobody
    expect(performance.now() - start).toBeLessThan(1_000)
  })

  it('writes the same letters in the same way, and keeps the tashkeel', () => {
    expect(normalizeName('\u0627\u0654حمد')).toBe('\u0623حمد')
    expect(normalizeName('مُحَمَّد')).toBe('مُحَمَّد'.normalize('NFC'))
  })
})

describe('normalizePhoneNumber', () => {
  const accepted = [
    '0599123456',
    '970599123456',
    '+970599123456',
    '00970599123456',
    '972599123456',
    '+972599123456',
    '00972599123456',
  ]

  it.each(accepted)('accepts %s', (input) => {
    expect(normalizePhoneNumber(input)).toBe(PHONE)
  })

  it.each(accepted)('accepts %s with a space or dash after every character', (input) => {
    expect(normalizePhoneNumber([...input].join(' '))).toBe(PHONE)
    expect(normalizePhoneNumber([...input].join('-'))).toBe(PHONE)
    expect(normalizePhoneNumber(` ${input} `)).toBe(PHONE)
  })

  it.each(accepted)('accepts %s in Arabic and Persian digits', (input) => {
    for (const digits of ['٠١٢٣٤٥٦٧٨٩', '۰۱۲۳۴۵۶۷۸۹']) {
      const typed = input.replace(/\d/g, (digit) => digits[Number(digit)])
      expect(typed).not.toBe(input)
      expect(normalizePhoneNumber(typed)).toBe(PHONE)
    }
  })

  it.each([
    ['nothing', ''],
    ['only spaces', '   '],
    ['too few digits', '059912345'],
    ['too many digits', '05991234567'],
    ['another prefix', '0699123456'],
    ['no zero at the start', '599123456'],
    ['a zero after the country code', '+9720599123456'],
    ['another country code', '+962599123456'],
    ['two country codes', '970970599123456'],
    ['a plus without a country code', '+0599123456'],
    ['a plus after 00', '00+970599123456'],
    ['letters', '05x9123456'],
    ['text after the number', '0599123456x'],
    ['two numbers', '0599123456,0599123457'],
    ['digits of another script', '05९९१२३४५६'],
  ])('refuses %s', (_case, input) => {
    expect(normalizePhoneNumber(input)).toBeNull()
  })

  it.each(accepted)('gives the same result when it runs twice on %s', (input) => {
    const once = normalizePhoneNumber(input)
    expect(once).not.toBeNull()
    expect(normalizePhoneNumber(once!)).toBe(once)
  })
})

describe('normalizeIdNumber', () => {
  it.each([
    ['123456789', '123456789'],
    ['012345678', '012345678'],
    ['000000001', '000000001'],
    ['٠١٢٣٤٥٦٧٨', '012345678'],
    ['٠12345٦٧٨', '012345678'],
    ['۰۱۲۳۴۵۶۷۸', '012345678'],
  ])('changes %s to %s', (input, expected) => {
    expect(normalizeIdNumber(input)).toBe(expected)
  })

  it.each([
    ['nothing', ''],
    ['8 digits', '12345678'],
    ['10 digits', '1234567890'],
    ['letters', '12345678a'],
    ['a sign', '-12345678'],
    ['a decimal point', '1234567.9'],
    ['spaces', '123 456 789'],
    ['a line break at the end', '123456789\n'],
  ])('refuses %s', (_case, input) => {
    expect(normalizeIdNumber(input)).toBeNull()
  })
})
