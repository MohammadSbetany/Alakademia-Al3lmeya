import { groupWarnings, unconfirmed, type Warning } from '@/lib/academics/warnings'
import { recordAuditLog } from '@/lib/audit'
import { insertUser, lockAccounts } from '@/lib/db/queries/users'
import {
  computeIdNumberHmac,
  extractLast4Digits,
  normalizeIdNumber,
  normalizeName,
  normalizePhoneNumber,
} from '@/lib/security'
import { changeAccount, requireActiveAdmin, type ActingAdmin } from './change'
import {
  checkNewAccount, firstMistake, isNewAccountRole, numberWarnings, type NewAccountRole, type SaveResult,
} from './form-rules'

export type NewAccount = { fullName: string; phoneNumber: string; idNumber: string; role: string }
export type CreatedAccount = { fullName: string }
export type NewUser = {
  /** What is saved of the account */
  data: { fullName: string; phoneNumber: string; idNumberHmac: string; idNumberLast4: string; role: NewAccountRole }
  /** What admin must confirm first (23.1) */
  warnings: Warning[]
}

/** Null when checkNewAccount() finds a mistake */
export function newUserOf(input: NewAccount): NewUser | null {
  const phoneNumber = normalizePhoneNumber(input.phoneNumber)
  const idNumber = normalizeIdNumber(input.idNumber.trim())
  const { role } = input
  if (firstMistake(checkNewAccount(input)) || !phoneNumber || !idNumber || !isNewAccountRole(role)) return null
  return {
    data: {
      fullName: normalizeName(input.fullName),
      phoneNumber,
      idNumberHmac: computeIdNumberHmac(idNumber),
      idNumberLast4: extractLast4Digits(idNumber),
      role,
    },
    warnings: numberWarnings({ phoneNumber, idNumber }),
  }
}

/** The details of the audit entry account_created. Of a warning only its code, never the number (23.8) */
export const createdDetails = (accountId: string, { data, warnings }: NewUser) =>
  ({ accountId, name: data.fullName, role: data.role, ...(warnings.length > 0 && { warnings }) })

/** Creates a teacher or a student, who can log in immediately */
export async function createAccount(
  admin: ActingAdmin,
  input: NewAccount,
  /** The fingerprints of the warnings that admin saw */
  confirmed: string[] = []
): Promise<SaveResult<CreatedAccount>> {
  const user = newUserOf(input)
  if (!user) return firstMistake(checkNewAccount(input))!

  const open = unconfirmed(groupWarnings(null, user.warnings), confirmed, false)
  if (open) return { success: false, warnings: open }

  return changeAccount(async (tx) => {
    await requireActiveAdmin(tx, await lockAccounts(tx, [admin.id]), admin)
    const accountId = await insertUser(tx, user.data)
    await recordAuditLog(tx, admin.id, 'account_created', createdDetails(accountId, user), admin.ipAddress)
    return { fullName: user.data.fullName }
  })
}
