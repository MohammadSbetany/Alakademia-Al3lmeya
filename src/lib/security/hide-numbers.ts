// Every pattern takes the digits of any keyboard (0123, \u0660... or \u06F0...). Each step inside a pattern takes at least
// one digit or letter, so a long text stays fast

/**
 * 7 or more digits. With spaces or dashes between them, 9 or more that start with 0, but not the 0 of a time
 * before a date (10:30 2026-12-27). A colon without a digit before it is no time: هاتف:02 292 1234. A date has at most 8 digits
 */
const LONG_NUMBER = /\p{Nd}{7,}|(?<!\p{Nd}:\p{Nd}?)[0\u0660\u06F0](?:[\s-]?\p{Nd}){8,}/gu
/** 0599.123.456, 0599/123456 or (0599) 123 456. A date never starts with 05 and a third digit */
const PHONE_NUMBER = /(?<!\p{Nd})[0\u0660\u06F0][5\u0665\u06F5]\p{Nd}(?:[^\p{L}\p{Nd}]{0,3}\p{Nd}){7}/gu
/**
 * A phone number of another country, as normalizePhoneNumber() takes it: +962 (79) 123.4567. Also with 00 in place of +,
 * but then without a space behind it: 10:00 05.10.2026 is a time and a date
 */
const FOREIGN_PHONE = /(?:\+|(?<!\p{Nd}:?)[0\u0660\u06F0]{2}(?=\p{Nd}))(?:[\s\p{Cf}\p{Pd}./()]{0,3}\p{Nd}){8,}/gu
/** An ID number in groups, such as 123 456 789 or 123.456.789: groups of 3 or more digits with 9 or more in all. A date has groups of 2 */
const GROUPED_NUMBER = /(?<!\p{Nd})\p{Nd}{3,}(?:[\s./_\u2010-\u2015-]\p{Nd}{3,})+(?!\p{Nd})/gu
/**
 * A passport number: 6 to 20 Latin letters and digits in one word, with 5 or more digits. So COVID19 and Word2019 stay.
 * An Arabic letter may stand right before it, as in \u0648AB123456
 */
const PASSPORT = /(?<![A-Za-z\p{Nd}])(?=\p{Nd}*[A-Za-z])(?=(?:[A-Za-z]*\p{Nd}){5})[A-Za-z\p{Nd}]{6,20}(?![A-Za-z\p{Nd}])/gu
/** Its letters written apart: AB 123456 or A-12345 */
const PASSPORT_IN_PARTS = /(?<![A-Za-z\p{Nd}])[A-Za-z]{1,3}[\s\p{Cf}\p{Pd}./]{1,3}\p{Nd}{5,}[A-Za-z]?(?![A-Za-z\p{Nd}])/gu

/**
 * Puts "…" in place of everything that looks like a phone or ID number, for a text that is kept for ever (21.5 of
 * academic-structure). Dates, years and counts stay. So do 6 digits alone, and a number that is written in words
 */
export const hideNumbers = (text: string): string =>
  text
    .replace(PASSPORT, '…')
    .replace(PASSPORT_IN_PARTS, '…')
    .replace(FOREIGN_PHONE, '…')
    .replace(LONG_NUMBER, '…')
    .replace(PHONE_NUMBER, '…')
    .replace(GROUPED_NUMBER, (groups) => (groups.replace(/\P{Nd}/gu, '').length >= 9 ? '…' : groups))
