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
import {
  adminWarnings, checkSingleAccount, firstMistake, isSingleAccountRole, numberWarnings, type SaveResult,
} from './form-rules'

export type NewAccount = { fullName: string; phoneNumber: string; idNumber: string; role: string }
export type CreatedAccount = { fullName: string }

/** Creates one account, whose owner can log in immediately. The only way of the site to create an admin (4.11) */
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
  const mistake = firstMistake(checkSingleAccount(input))
  if (mistake || !phoneNumber || !idNumber || !isSingleAccountRole(role)) return mistake!

  const warnings = [...adminWarnings(role, fullName), ...numberWarnings({ phoneNumber, idNumber })]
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
    // The action of the command on the server too, so one search finds every admin. Only here it has a user
    const action = role === 'ADMIN' ? 'admin_created' : 'account_created'
    await recordAuditLog(tx, admin.id, action, details, admin.ipAddress)
    return { fullName }
  })
}
