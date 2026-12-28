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
 * Only for a text with a limited length: NFC needs minutes for one MB of tashkeel, and the whole site waits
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

/** What people write between the digits, and signs without a shape that come with a copied number */
const BETWEEN = /[\s\p{Cf}\p{Pd}./()]/gu
const compact = (input: string): string => convertArabicDigits(input).replace(BETWEEN, '')

/** E.164. A number with 970 or 972 must be a mobile number of here: otherwise one phone could have two forms */
const OTHER_PHONE = /^\+(?!97[02])[1-9]\d{7,14}$/

/**
 * Returns 05XXXXXXXX, or + with the country code for a number of another country, or null.
 * Saving, login and the login limits all use this form. If it changes, people are locked out.
 */
export function normalizePhoneNumber(input: string): string | null {
  const typed = compact(input)
  const phone = typed.replace(/^(?:00|\+)?97[02]/, '0')
  if (isUsualPhoneNumber(phone)) return phone
  return OTHER_PHONE.test(typed) ? typed : null
}

/** Takes the result of normalizePhoneNumber. For any other number, admin gets a warning */
export const isUsualPhoneNumber = (phoneNumber: string): boolean => /^05\d{8}$/.test(phoneNumber)

/**
 * Returns the ID number, or null. It stays a string, because zeros at the start count. A passport has Latin letters.
 * It is the secret of the account, so nobody can save one with less than 6 characters, also not admin.
 * Its HMAC is saved: if this form changes, people are locked out.
 */
export function normalizeIdNumber(input: string): string | null {
  const idNumber = compact(input)
  // Before toUpperCase(), which makes Latin letters out of a few others
  return /^[\dA-Za-z]{6,20}$/.test(idNumber) ? idNumber.toUpperCase() : null
}

/** Takes the result of normalizeIdNumber. For any other number, admin gets a warning */
export const isUsualIdNumber = (idNumber: string): boolean => /^\d{9}$/.test(idNumber)
