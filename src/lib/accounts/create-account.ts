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
import { checkNewAccount, firstMistake, isNewAccountRole, type AccountResult, type NewAccountRole } from './form-rules'

export type NewAccount = { fullName: string; phoneNumber: string; idNumber: string; role: string }
export type CreatedAccount = { fullName: string }
export type NewUser = {
  fullName: string
  phoneNumber: string
  idNumberHmac: string
  idNumberLast4: string
  role: NewAccountRole
}

/** What is saved of a new account, or null when checkNewAccount() finds a mistake */
export function newUserOf(input: NewAccount): NewUser | null {
  const phoneNumber = normalizePhoneNumber(input.phoneNumber)
  const idNumber = normalizeIdNumber(input.idNumber.trim())
  const { role } = input
  if (firstMistake(checkNewAccount(input)) || !phoneNumber || !idNumber || !isNewAccountRole(role)) return null
  return {
    fullName: normalizeName(input.fullName),
    phoneNumber,
    idNumberHmac: computeIdNumberHmac(idNumber),
    idNumberLast4: extractLast4Digits(idNumber),
    role,
  }
}

/** The details of the audit entry account_created */
export const createdDetails = (accountId: string, { fullName: name, role }: NewUser) => ({ accountId, name, role })

/** Creates a teacher or a student, who can log in immediately */
export async function createAccount(
  admin: ActingAdmin,
  input: NewAccount
): Promise<AccountResult<CreatedAccount>> {
  const user = newUserOf(input)
  if (!user) return firstMistake(checkNewAccount(input))!

  return changeAccount(async (tx) => {
    await requireActiveAdmin(tx, await lockAccounts(tx, [admin.id]), admin)
    const accountId = await insertUser(tx, user)
    await recordAuditLog(tx, admin.id, 'account_created', createdDetails(accountId, user), admin.ipAddress)
    return { fullName: user.fullName }
  })
}
