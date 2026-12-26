import { recordAuditLog } from '@/lib/audit'
import { issueActivationCode } from '@/lib/auth'
import { insertUser, lockAccounts } from '@/lib/db/queries/users'
import {
  computeIdNumberHmac,
  extractLast4Digits,
  normalizeIdNumber,
  normalizeName,
  normalizePhoneNumber,
} from '@/lib/security'
import { changeAccount, requireActiveAdmin, type ActingAdmin } from './change'
import { checkNewAccount, firstMistake, isNewAccountRole, type AccountResult } from './form-rules'

export type NewAccount = { fullName: string; phoneNumber: string; idNumber: string; role: string }
/** The code is shown once. It is not saved, so nobody can read it again. */
export type CreatedAccount = { fullName: string; code: string }

/** Creates a teacher or a student without a password, and returns the activation code */
export async function createAccount(
  admin: ActingAdmin,
  input: NewAccount
): Promise<AccountResult<CreatedAccount>> {
  const fullName = normalizeName(input.fullName)
  const phoneNumber = normalizePhoneNumber(input.phoneNumber)
  const idNumber = normalizeIdNumber(input.idNumber.trim())
  const { role } = input
  const mistake = firstMistake(checkNewAccount(input))
  if (mistake || !phoneNumber || !idNumber || !isNewAccountRole(role)) return mistake!

  return changeAccount(async (tx) => {
    requireActiveAdmin(await lockAccounts(tx, [admin.id]), admin)
    const accountId = await insertUser(tx, {
      fullName,
      phoneNumber,
      idNumberHmac: computeIdNumberHmac(idNumber),
      idNumberLast4: extractLast4Digits(idNumber),
      role,
    })
    const code = await issueActivationCode(tx, accountId)
    await recordAuditLog(tx, admin.id, 'account_created', { accountId, name: fullName, role }, admin.ipAddress)
    return { fullName, code }
  })
}
