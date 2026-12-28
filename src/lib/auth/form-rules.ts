import type { MessageKey } from '@/lib/i18n'
import { isUsualIdNumber, normalizeIdNumber, normalizePhoneNumber } from '@/lib/security/normalize'

// The forms in the browser and the server both use these rules, so they give the same messages.
// Browser code imports this file directly, because '@/lib/auth' needs the database.

export type AuthField = 'phoneNumber' | 'idNumber'
export type FieldErrors = Partial<Record<AuthField, MessageKey>>

/** What an action returns when it does not redirect. Without a field, the error belongs to the whole form. */
export type AuthError = { success: false; error: MessageKey; field?: AuthField }

export function checkIdentity(form: { phoneNumber: string; idNumber: string }): FieldErrors {
  const errors: FieldErrors = {}
  if (normalizePhoneNumber(form.phoneNumber) === null) errors.phoneNumber = 'account.phoneInvalid'
  if (normalizeIdNumber(form.idNumber.trim()) === null) errors.idNumber = 'account.idNumberInvalid'
  return errors
}

/**
 * The ID number, when it has only digits but not 9. Then the login form asks once before it sends it: a forgotten digit
 * would be a failed attempt. A number with letters was typed on purpose
 */
export function doubtfulIdNumber(typed: string): string | null {
  const idNumber = normalizeIdNumber(typed)
  return idNumber && /^\d+$/.test(idNumber) && !isUsualIdNumber(idNumber) ? idNumber : null
}

/** The first error, in the order of the rules, or null */
export function firstError(errors: FieldErrors): AuthError | null {
  const [first] = Object.entries(errors) as [AuthField, MessageKey][]
  return first ? { success: false, field: first[0], error: first[1] } : null
}
