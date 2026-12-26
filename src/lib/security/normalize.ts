const ARABIC_ZERO = 0x0660

/** Changes Arabic digits to 0-9 and leaves everything else as it is */
export function convertArabicDigits(input: string): string {
  return input.replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - ARABIC_ZERO))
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
