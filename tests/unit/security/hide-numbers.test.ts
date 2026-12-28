import { describe, expect, it } from 'vitest'
import { hideNumbers, normalizeIdNumber, normalizePhoneNumber } from '@/lib/security'

describe('hideNumbers', () => {
  it.each([
    // Phone numbers of other countries, in every way that normalizePhoneNumber() takes
    '+962791234567', '+962 79 123 4567', '+962-79-123-4567', '+962 (79) 123.4567', '+962/79/1234567', '+٩٦٢ ٧٩ ١٢٣ ٤٥٦٧',
    '+44 20 7946 0958', '+47 22 12 34 56', '+290 2 1234', '(+1) 202.555.0143', '\u202a+962 79 123 4567\u202c',
  ])('hides the phone number %s', (phone) => {
    expect(normalizePhoneNumber(phone)).toMatch(/^\+/)
    expect(hideNumbers(`هاتفه ${phone} في عمان`)).not.toMatch(/\p{Nd}/u)
  })

  it.each([
    'KB123456', 'kb123456', 'A1234567', 'AB12345', 'A12345678', '12AB34567', 'C01X00T47', '1234567A', 'K\u0661\u0662\u0663\u0664\u0665\u0666',
    'AB 123456', 'A-1234567', 'AB. 123456', 'AB 123456 C', 'AB123456789012345678',
  ])('hides the passport number %s', (passport) => {
    expect(normalizeIdNumber(passport)).not.toBeNull()
    for (const text of [`جوازه ${passport}، ساري`, `جوازه (${passport})`, `و${passport}`, passport]) {
      expect(hideNumbers(text)).not.toMatch(/\p{Nd}/u)
    }
  })

  it('hides 00 in place of +', () => {
    expect(hideNumbers('00962.79.123.4567 أو ٠٠٩٦٢ ٧٩ ١٢٣ ٤٥٦٧')).toBe('… أو …')
  })

  // A colon stands before the minutes of a time, but also after the word "phone"
  it.each(['02 292 1234', '00962 79 123 4567', '01-2345-678', '٠٢ ٢٩٢ ١٢٣٤'])('hides %s right behind a colon', (number) => {
    expect(hideNumbers(`هاتف:${number}`)).toBe('هاتف:…')
  })

  it('leaves the words around a number', () => {
    expect(hideNumbers('سافر، جوازه KB123456 وهاتفه +962 79 123 4567، ويعود في 2027-02-01')).toBe(
      'سافر، جوازه … وهاتفه …، ويعود في 2027-02-01'
    )
  })

  it.each([
    'من 05-10-2026 إلى 2026-12-27، 20 علامة',
    'من 05/09/2026 10:30 حتى 05.10.2026 12:00، 2026/2027',
    'الساعة 10:00 05.10.2026 والساعة 00:30 2026-12-27 و10:00 05-10-2026',
    'العام 2025-2026، 120 طالبا في 3 صفوف',
    'COVID19 و Word2019 و A4 و Q1 2026',
    'Class B 05/10/2026',
    '2026-12-27T10:00:00.000Z',
    'زيادة +5 علامات، + 10 لاحقا',
    'الصف 123456',
    'أحمد بن محمد',
  ])('leaves %s', (text) => {
    expect(hideNumbers(text)).toBe(text)
  })

  it('stays fast with a long text', () => {
    const start = performance.now()
    for (const part of ['A', '1', 'A1', '+', '+1 ', '0 ', '05', '111.', 'A 1234', '. ']) hideNumbers(part.repeat(20_000 / part.length))
    expect(performance.now() - start).toBeLessThan(2_000)
  })
})
