// The same rule is fold_text() in the database, which fills users.search_name and subjects.search_name.
// tests/integration/arabic/fold.test.ts compares both for every character. A change needs a migration: it replaces the
// function, and calculates search_name and questions.search_text again

/**
 * Signs without a shape, then marks: tashkeel, the hamza and madda that NFKD takes off their letter, Quran marks and tatweel.
 * Ranges instead of \p{M}, because PostgreSQL has no such class
 */
const REMOVED = new RegExp(
  '[\\u00AD\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFE00-\\uFE0F\\uFEFF' +
    '\\uFFF0-\\uFFFB\\u{E0000}-\\u{E0FFF}' +
    '\\u0300-\\u036F\\u0610-\\u061A\\u0640\\u064B-\\u065F\\u0670\\u06D6-\\u06ED\\u0890-\\u089F\\u08CA-\\u08FF\\u1AB0-\\u1AFF' +
    '\\u1DC0-\\u1DFF\\u20D0-\\u20FF\\uFE20-\\uFE2F]',
  'gu'
)
/** Also line breaks, control characters and the empty Braille sign. NFKD turns the other wide and narrow spaces into normal ones */
const SPACES = /[\u0000-\u0020\u007F-\u00A0\u1680\u2028\u2029\u2800]+/g

/** ٱ, ى and ة, the Persian ی and ک, the Arabic and Persian digits, and capital letters */
const FROM = '\u0671\u0649\u0629\u06CC\u06A9٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const TO = '\u0627\u064A\u0647\u064A\u064301234567890123456789abcdefghijklmnopqrstuvwxyz'
const LETTERS = new Map([...FROM].map((letter, i) => [letter, TO[i]]))
const CHANGED = new RegExp(`[${FROM}]`, 'g')

/**
 * What a search compares, for the typed and for the saved text: without tashkeel, tatweel and signs without a shape,
 * أ إ آ ٱ as ا, ى and ئ as ي, ؤ as و, ة as ه, digits as 0123, small letters and one space between words.
 * NFKD also turns letters that were copied from a PDF into normal ones. Never show or save this text as a name.
 */
export const foldText = (text: string): string =>
  text
    .replace(/\p{Cs}/gu, '') // Half of a character, which PostgreSQL refuses
    .normalize('NFKD')
    .replace(REMOVED, '')
    .replace(CHANGED, (letter) => LETTERS.get(letter)!)
    .replace(SPACES, ' ')
    .replace(/^ | $/g, '')

/**
 * For a list that is already on the page. A typed text of which nothing stays, for example only tatweel, finds nobody,
 * as in `containing` of the database queries
 */
export const isFound = (saved: string, typed: string): boolean => foldText(saved).includes(foldText(typed) || typed.trim())
