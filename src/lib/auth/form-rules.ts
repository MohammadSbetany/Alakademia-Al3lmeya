import type { MessageKey } from '@/lib/i18n'
import { convertArabicDigits, normalizeIdNumber, normalizePhoneNumber } from '@/lib/security/normalize'

// The forms in the browser and the server both use these rules, so they give the same messages.
// Browser code imports this file directly, because '@/lib/auth' needs the database.

export type AuthField = 'phoneNumber' | 'idNumber' | 'code' | 'password' | 'passwordConfirmation'
export type FieldErrors = Partial<Record<AuthField, MessageKey>>

/** What an action returns when it does not redirect. Without a field, the error belongs to the whole form. */
export type AuthError = { success: false; error: MessageKey; field?: AuthField }

const MIN_PASSWORD_LENGTH = 8
export const MAX_PASSWORD_LENGTH = 128

export function checkIdentity(form: { phoneNumber: string; idNumber: string }): FieldErrors {
  const errors: FieldErrors = {}
  if (normalizePhoneNumber(form.phoneNumber) === null) errors.phoneNumber = 'account.phoneInvalid'
  if (normalizeIdNumber(form.idNumber.trim()) === null) errors.idNumber = 'account.idNumberInvalid'
  return errors
}

/** Only in the browser, before sending. The server counts every other text as a wrong code. */
export function checkCode(code: string): FieldErrors {
  return /^\d{6}$/.test(convertArabicDigits(code.trim())) ? {} : { code: 'activation.codeInvalid' }
}

export function checkNewPassword(form: { password: string; passwordConfirmation: string }): FieldErrors {
  const { password, passwordConfirmation } = form
  if (password.length < MIN_PASSWORD_LENGTH) return { password: 'activation.passwordTooShort' }
  if (password.length > MAX_PASSWORD_LENGTH) return { password: 'activation.passwordTooLong' }
  // The digits of every keyboard are the same, as in hashPassword
  if (convertArabicDigits(password) !== convertArabicDigits(passwordConfirmation)) {
    return { passwordConfirmation: 'activation.passwordMismatch' }
  }
  return {}
}

/** The first error, in the order of the rules, or null */
export function firstError(errors: FieldErrors): AuthError | null {
  const [first] = Object.entries(errors) as [AuthField, MessageKey][]
  return first ? { success: false, field: first[0], error: first[1] } : null
}
