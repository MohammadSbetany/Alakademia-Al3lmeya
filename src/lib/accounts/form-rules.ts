import type { Warning, WarningGroup } from '@/lib/academics/warnings'
import { checkIdentity } from '@/lib/auth/form-rules'
import type { MessageKey } from '@/lib/i18n'
import { hideNumbers } from '@/lib/security/hide-numbers'
import { isUsualIdNumber, isUsualPhoneNumber, normalizeName } from '@/lib/security/normalize'

// The forms in the browser and the server both use these rules, so they give the same messages.
// Browser code imports this file directly, because '@/lib/accounts' needs the database.

/** The usual roles of a new account. Every page and list uses these, except the form for one account */
export const NEW_ACCOUNT_ROLES = ['TEACHER', 'STUDENT'] as const
export type NewAccountRole = (typeof NEW_ACCOUNT_ROLES)[number]

/** Only for createAccount() and its form: an admin needs the confirmation of W59 for each person (4.12) */
export const SINGLE_ACCOUNT_ROLES = [...NEW_ACCOUNT_ROLES, 'ADMIN'] as const
export type SingleAccountRole = (typeof SINGLE_ACCOUNT_ROLES)[number]

export type AccountField = 'fullName' | 'phoneNumber' | 'idNumber' | 'role'
export type AccountFieldErrors = Partial<Record<AccountField, MessageKey>>

/** Without a field, the error belongs to the whole form or dialog */
export type AccountError = { success: false; error: MessageKey; field?: AccountField }
export type AccountResult<T> = { success: true; data: T } | AccountError
/** Nothing is saved before admin confirms these */
export type AccountWarnings = { success: false; warnings: WarningGroup[] }
export type SaveResult<T> = AccountResult<T> | AccountWarnings

const MAX_NAME_LENGTH = 100

type Details = { fullName: string; phoneNumber: string; idNumber: string }

/** Refuses the role ADMIN */
export function checkNewAccount(form: Details & { role: string }): AccountFieldErrors {
  return { ...checkDetails(form), ...(!isNewAccountRole(form.role) && { role: 'account.roleInvalid' as const }) }
}

/** The same for the form for one account, which can also create an admin */
export function checkSingleAccount(form: Details & { role: string }): AccountFieldErrors {
  return { ...checkDetails(form), ...(!isSingleAccountRole(form.role) && { role: 'account.roleInvalid' as const }) }
}

/** An empty ID number means that it does not change: the site cannot show the old one */
export function checkAccountChanges(form: Details): AccountFieldErrors {
  const { idNumber, ...errors } = checkDetails(form)
  return form.idNumber.trim() ? { ...errors, ...(idNumber && { idNumber }) } : errors
}

export const isNewAccountRole = (role: string): role is NewAccountRole =>
  (NEW_ACCOUNT_ROLES as readonly string[]).includes(role)

export const isSingleAccountRole = (role: string): role is SingleAccountRole =>
  (SINGLE_ACCOUNT_ROLES as readonly string[]).includes(role)

/**
 * Takes a name from normalizeName. At least one letter, and no 7 digits in a row, also with a space, a dash or
 * an invisible joiner between them, and nothing else that hideNumbers() would hide, such as a passport number:
 * a phone or ID number in the wrong field would stay in the audit log for ever.
 */
export const isValidName = (name: string) =>
  name.length <= MAX_NAME_LENGTH && /\p{L}/u.test(name) && !/(?:\p{Nd}[\s\u200c\u200d-]?){7}/u.test(name) &&
  hideNumbers(name) === name

function checkDetails({ fullName, phoneNumber, idNumber }: Details): AccountFieldErrors {
  const errors: AccountFieldErrors = {}
  if (!isValidName(normalizeName(fullName))) errors.fullName = 'account.nameInvalid'
  return { ...errors, ...checkIdentity({ phoneNumber, idNumber }) }
}

/** 23.1. Takes the normal forms, and only those that are new for the account */
export function numberWarnings({ phoneNumber, idNumber }: { phoneNumber?: string; idNumber?: string }): Warning[] {
  const warnings: Warning[] = []
  if (phoneNumber && !isUsualPhoneNumber(phoneNumber)) warnings.push({ code: 'W57', params: {} })
  if (idNumber && !isUsualIdNumber(idNumber)) warnings.push({ code: 'W58', params: {} })
  return warnings
}

/** 4.12: what an admin can do, before admin creates another one */
export const adminWarnings = (role: SingleAccountRole, name: string): Warning[] =>
  role === 'ADMIN' ? [{ code: 'W59', params: { name } }] : []

/** The first error, in the order of the fields, or null */
export function firstMistake(errors: AccountFieldErrors): AccountError | null {
  const [first] = Object.entries(errors) as [AccountField, MessageKey][]
  return first ? { success: false, field: first[0], error: first[1] } : null
}
