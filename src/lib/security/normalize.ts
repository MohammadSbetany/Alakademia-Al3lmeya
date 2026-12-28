/** Changes Arabic digits (\u0660-\u0669) and Persian digits (\u06f0-\u06f9) to 0-9, and nothing else */
export function convertArabicDigits(input: string): string {
  // The last 4 bits of these characters are the digit itself
  return input.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
}

/** Signs without a shape, also those that Unicode calls a letter, and the marks beside a text */
const SHAPELESS = /[\p{Default_Ignorable_Code_Point}\ufff9-\ufffb]/gu
/** They stay inside a word: Persian words and some emoji need them */
const JOINERS = '\u200c\u200d'
// The look behind keeps it fast: without it, a long row of joiners inside a word is read again from each of its signs
const JOINERS_AT_END = /^[\u200c\u200d]+|(?<![\u200c\u200d])[\u200c\u200d]+$/g
/** Also the empty Braille sign, which looks like a space */
const SPACES = /[\s\p{Cc}\u2800]+/gu

/**
 * One space between the words, and none of the invisible signs that come with text from other apps.
 * Only for a text with a limited length: NFC needs a minute for one MB of tashkeel, and the whole site waits
 */
export function normalizeName(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\p{Cs}/gu, '') // Half of a character, which PostgreSQL refuses
    .replace(SHAPELESS, (sign) => (JOINERS.includes(sign) ? sign : ''))
    .split(SPACES)
    .map((word) => word.replace(JOINERS_AT_END, '')) // There they join nothing
    .filter(Boolean)
    .join(' ')
}

/** Returns 05XXXXXXXX, or null if the input is not an accepted phone number */
export function normalizePhoneNumber(input: string): string | null {
  const phone = convertArabicDigits(input)
    .replace(/[\s-]/g, '')
    .replace(/^(?:00|\+)?97[02]/, '0')
  return /^05\d{8}$/.test(phone) ? phone : null
}

/** Returns the 9 digits, or null. It stays a string, because zeros at the start count. */
export function normalizeIdNumber(input: string): string | null {
  const idNumber = convertArabicDigits(input)
  return /^\d{9}$/.test(idNumber) ? idNumber : null
}
