import { groupWarnings, unconfirmed } from '@/lib/academics/warnings'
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
import { checkNewAccount, firstMistake, isNewAccountRole, numberWarnings, type SaveResult } from './form-rules'

export type NewAccount = { fullName: string; phoneNumber: string; idNumber: string; role: string }
export type CreatedAccount = { fullName: string }

/** Creates a teacher or a student, who can log in immediately */
export async function createAccount(
  admin: ActingAdmin,
  input: NewAccount,
  /** The fingerprints of the warnings that admin saw */
  confirmed: string[] = []
): Promise<SaveResult<CreatedAccount>> {
  const fullName = normalizeName(input.fullName)
  const phoneNumber = normalizePhoneNumber(input.phoneNumber)
  const idNumber = normalizeIdNumber(input.idNumber.trim())
  const { role } = input
  const mistake = firstMistake(checkNewAccount(input))
  if (mistake || !phoneNumber || !idNumber || !isNewAccountRole(role)) return mistake!

  const warnings = numberWarnings({ phoneNumber, idNumber })
  const open = unconfirmed(groupWarnings(null, warnings), confirmed, false)
  if (open) return { success: false, warnings: open }

  return changeAccount(async (tx) => {
    await requireActiveAdmin(tx, await lockAccounts(tx, [admin.id]), admin)
    const accountId = await insertUser(tx, {
      fullName,
      phoneNumber,
      idNumberHmac: computeIdNumberHmac(idNumber),
      idNumberLast4: extractLast4Digits(idNumber),
      role,
    })
    const details = { accountId, name: fullName, role, ...(warnings.length > 0 && { warnings }) }
    await recordAuditLog(tx, admin.id, 'account_created', details, admin.ipAddress)
    return { fullName }
  })
}
