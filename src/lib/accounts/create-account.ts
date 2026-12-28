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
  adminWarnings, checkNewAccount, checkSingleAccount, firstMistake, isNewAccountRole, isSingleAccountRole, numberWarnings,
  type NewAccountRole, type SaveResult, type SingleAccountRole,
} from './form-rules'

export type NewAccount = { fullName: string; phoneNumber: string; idNumber: string; role: string }
export type CreatedAccount = { fullName: string }
export type NewUser<Role extends SingleAccountRole = NewAccountRole> = {
  /** What is saved of the account */
  data: { fullName: string; phoneNumber: string; idNumberHmac: string; idNumberLast4: string; role: Role }
  /** What admin must confirm first (4.12, 23.1) */
  warnings: Warning[]
}

/** The caller has checked the input. Null when a number has no right form */
function userWith<Role extends SingleAccountRole>(input: NewAccount, role: Role): NewUser<Role> | null {
  const fullName = normalizeName(input.fullName)
  const phoneNumber = normalizePhoneNumber(input.phoneNumber)
  const idNumber = normalizeIdNumber(input.idNumber.trim())
  if (!phoneNumber || !idNumber) return null
  return {
    data: { fullName, phoneNumber, idNumberHmac: computeIdNumberHmac(idNumber), idNumberLast4: extractLast4Digits(idNumber), role },
    warnings: [...adminWarnings(role, fullName), ...numberWarnings({ phoneNumber, idNumber })],
  }
}

/** For many accounts. Null when checkNewAccount() finds a mistake, which the role ADMIN is */
export function newUserOf(input: NewAccount): NewUser | null {
  const { role } = input
  return !firstMistake(checkNewAccount(input)) && isNewAccountRole(role) ? userWith(input, role) : null
}

/** The details of the audit entry of a new account. Of the numbers only the codes of the warnings (23.8) */
export const createdDetails = (accountId: string, { data, warnings }: NewUser<SingleAccountRole>) =>
  ({ accountId, name: data.fullName, role: data.role, ...(warnings.length > 0 && { warnings }) })

/** Creates one account, whose owner can log in immediately. The only way of the site to create an admin (4.11) */
export async function createAccount(
  admin: ActingAdmin,
  input: NewAccount,
  /** The fingerprints of the warnings that admin saw */
  confirmed: string[] = []
): Promise<SaveResult<CreatedAccount>> {
  const { role } = input
  const mistake = firstMistake(checkSingleAccount(input))
  const user = !mistake && isSingleAccountRole(role) ? userWith(input, role) : null
  if (!user) return mistake!

  const open = unconfirmed(groupWarnings(null, user.warnings), confirmed, false)
  if (open) return { success: false, warnings: open }

  return changeAccount(async (tx) => {
    await requireActiveAdmin(tx, await lockAccounts(tx, [admin.id]), admin)
    const accountId = await insertUser(tx, user.data)
    // The action of the command on the server too, so one search finds every admin. Only here it has a user
    const action = role === 'ADMIN' ? 'admin_created' : 'account_created'
    await recordAuditLog(tx, admin.id, action, createdDetails(accountId, user), admin.ipAddress)
    return { fullName: user.data.fullName }
  })
}
