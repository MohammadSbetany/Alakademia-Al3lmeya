import { checkIdentity } from '@/lib/auth/form-rules'
import type { MessageKey } from '@/lib/i18n'
import { normalizeName } from '@/lib/security/normalize'

// The forms in the browser and the server both use these rules, so they give the same messages.
// Browser code imports this file directly, because '@/lib/accounts' needs the database.

/** The roles that a page may give. New admins come only from the command on the server. */
export const NEW_ACCOUNT_ROLES = ['TEACHER', 'STUDENT'] as const
export type NewAccountRole = (typeof NEW_ACCOUNT_ROLES)[number]

export type AccountField = 'fullName' | 'phoneNumber' | 'idNumber' | 'role'
export type AccountFieldErrors = Partial<Record<AccountField, MessageKey>>

/** Without a field, the error belongs to the whole form or dialog */
export type AccountError = { success: false; error: MessageKey; field?: AccountField }
export type AccountResult<T> = { success: true; data: T } | AccountError

const MAX_NAME_LENGTH = 100

type Details = { fullName: string; phoneNumber: string; idNumber: string }

export function checkNewAccount(form: Details & { role: string }): AccountFieldErrors {
  const errors = checkDetails(form)
  if (!isNewAccountRole(form.role)) errors.role = 'account.roleInvalid'
  return errors
}

/** An empty ID number means that it does not change: the site cannot show the old one */
export function checkAccountChanges(form: Details): AccountFieldErrors {
  const { idNumber, ...errors } = checkDetails(form)
  return form.idNumber.trim() ? { ...errors, ...(idNumber && { idNumber }) } : errors
}

export const isNewAccountRole = (role: string): role is NewAccountRole =>
  (NEW_ACCOUNT_ROLES as readonly string[]).includes(role)

function checkDetails({ fullName, phoneNumber, idNumber }: Details): AccountFieldErrors {
  const name = normalizeName(fullName)
  const errors: AccountFieldErrors = {}
  // At least one letter, so a phone number in the wrong field is noticed
  if (!/\p{L}/u.test(name) || name.length > MAX_NAME_LENGTH) errors.fullName = 'account.nameInvalid'
  return { ...errors, ...checkIdentity({ phoneNumber, idNumber }) }
}

/** The first error, in the order of the fields, or null */
export function firstMistake(errors: AccountFieldErrors): AccountError | null {
  const [first] = Object.entries(errors) as [AccountField, MessageKey][]
  return first ? { success: false, field: first[0], error: first[1] } : null
}
