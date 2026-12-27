/** Changes Arabic digits (\u0660-\u0669) and Persian digits (\u06f0-\u06f9) to 0-9, and nothing else */
export function convertArabicDigits(input: string): string {
  // The last 4 bits of these characters are the digit itself
  return input.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
}

/** One space between the words, and none of the invisible signs that come with text from other apps */
export function normalizeName(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\p{Cs}/gu, '') // Half of a character, which PostgreSQL refuses
    .replace(/[\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim()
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
