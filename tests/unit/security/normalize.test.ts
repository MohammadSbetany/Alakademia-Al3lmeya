import { describe, expect, it } from 'vitest'
import {
  convertArabicDigits, isUsualIdNumber, isUsualPhoneNumber, normalizeIdNumber, normalizeName, normalizePhoneNumber,
} from '@/lib/security'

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
    ['another country without the +', '962791234567'],
    ['another country with 00', '00962791234567'],
    ['a zero too much at the start', '00599123456'],
    ['a zero after the +', '+0962791234567'],
    ['a number of here that is not a mobile phone', '+97022345678'],
    ['another country with too few digits', '+9627912'],
    ['another country with too many digits', '+9627912345678901'],
    ['a + in the middle', '962+791234567'],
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

  it.each([
    ['+962791234567', '+962791234567'],
    [' +962 (79) 123-4567 ', '+962791234567'],
    ['+٩٦٢ ٧٩ ١٢٣ ٤٥٦٧', '+962791234567'],
    // Copied from the contacts of a phone in Arabic
    ['\u202a+962\u00a079\u2011123.4567\u202c', '+962791234567'],
    ['+1 212 555 0100', '+12125550100'],
  ])('accepts %s of another country, always with the +', (input, expected) => {
    expect(normalizePhoneNumber(input)).toBe(expected)
    expect(normalizePhoneNumber(expected)).toBe(expected)
    expect(isUsualPhoneNumber(expected)).toBe(false)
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
    ['a123456', 'A123456'],
    ['A 123-456', 'A123456'],
    ['12.34.56/789', '123456789'],
    ['123 456 789\n', '123456789'],
    ['\u200fab١٢٣٤٥٦\u200e', 'AB123456'],
    ['12345678', '12345678'],
    ['1234567890', '1234567890'],
    ['123456', '123456'],
    ['A'.repeat(20), 'A'.repeat(20)],
  ])('changes %j to the one form %s', (input, expected) => {
    expect(normalizeIdNumber(input)).toBe(expected)
    expect(normalizeIdNumber(expected)).toBe(expected)
    expect(isUsualIdNumber(expected)).toBe(expected === '123456789')
  })

  it.each([
    ['nothing', ''],
    ['4 digits, also for admin', '1234'],
    ['5 digits, also for admin', '12345'],
    ['5 characters with signs between them', '1-2-3-4-5'],
    ['21 characters', '1'.repeat(21)],
    // Left out, it would be a shorter secret, and the number of somebody else
    ['Arabic letters', 'أب123456'],
    ['a letter that looks like a Latin one', '\u0410123456'],
    // toUpperCase() makes I, S and SS out of these
    ['letters that become Latin ones', '\u0131123456'],
    ['a long s', '\u017f123456'],
    ['a sharp s', '\u00df123456'],
    ['digits of another script', '\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18\uff19'],
    ['a comma', '123456,789'],
    ['an underline', '1234_56789'],
  ])('refuses %s', (_case, input) => {
    expect(normalizeIdNumber(input)).toBeNull()
  })
})

// The HMAC of every saved ID number was made from the old form, and every saved phone number has it.
// These are the rules from before the numbers of another form. Never change this copy
describe('the numbers that were accepted before', () => {
  const digits = (text: string) =>
    text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
  const oldPhone = (input: string) => {
    const phone = digits(input).replace(/[\s-]/g, '').replace(/^(?:00|\+)?97[02]/, '0')
    return /^05\d{8}$/.test(phone) ? phone : null
  }
  const oldIdNumber = (input: string) => (/^\d{9}$/.test(digits(input)) ? digits(input) : null)

  // The same texts in every run
  let seed = 1
  const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
  const pick = (from: string[]) => from[random(from.length)]
  const typeDigit = () => String.fromCharCode(pick(['0', '\u0660', '\u06f0']).charCodeAt(0) + random(10))
  const typed = (starts: string[], length: number, between: string[]) =>
    pick(starts) + Array.from({ length }, () => typeDigit() + pick(between)).join('')

  it('have the same form now', () => {
    let accepted = 0
    for (let i = 0; i < 20_000; i++) {
      const phone = typed(['05', '+9705', '009725', '972 5', '9705', '\u0660\u0665', '+96279', '5', '06'], 8 + (random(8) === 0 ? 1 : 0), ['', '', ' ', '-'])
      const idNumber = typed([''], 9 + (random(8) === 0 ? 1 : 0), [''])
      for (const [before, now] of [[oldPhone(phone), normalizePhoneNumber(phone)], [oldIdNumber(idNumber), normalizeIdNumber(idNumber)]]) {
        if (before === null) continue
        accepted += 1
        expect(now).toBe(before)
      }
      if (oldPhone(phone)) expect(isUsualPhoneNumber(normalizePhoneNumber(phone)!)).toBe(true)
      // What is new is never usual, so admin always gets the warning
      else if (normalizePhoneNumber(phone)) expect(isUsualPhoneNumber(normalizePhoneNumber(phone)!)).toBe(false)
    }
    expect(accepted).toBeGreaterThan(20_000)
  })
})
