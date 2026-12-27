import { recordAuditLog } from '@/lib/audit'
import { deleteUserSessions } from '@/lib/auth'
import { updateUser, type UserChanges } from '@/lib/db/queries/users'
import {
  computeIdNumberHmac,
  extractLast4Digits,
  normalizeIdNumber,
  normalizeName,
  normalizePhoneNumber,
} from '@/lib/security'
import { changeAccount, lockForChange, refuse, type ActingAdmin } from './change'
import { checkAccountChanges, firstMistake, type AccountResult } from './form-rules'

/** An empty ID number stays as it is. There is no role: it cannot be changed. */
export type AccountChanges = {
  id: string
  fullName: string
  phoneNumber: string
  idNumber: string
  /** What the page showed when admin opened it */
  shownName?: string
  shownPhone?: string
}

/**
 * Saves what is different, with one audit entry for each changed field.
 * The phone and ID number are the login, so a change of one ends the sessions that were made with the old ones.
 */
export async function editAccount(admin: ActingAdmin, input: AccountChanges): Promise<AccountResult<null>> {
  const mistake = firstMistake(checkAccountChanges(input))
  const phoneNumber = normalizePhoneNumber(input.phoneNumber)
  if (mistake || !phoneNumber) return mistake!
  const fullName = normalizeName(input.fullName)
  const idNumber = normalizeIdNumber(input.idNumber.trim())
  const accountId = input.id

  return changeAccount(async (tx) => {
    const old = await lockForChange(tx, admin, accountId)
    const changes: UserChanges = {}
    if (fullName !== old.fullName) changes.fullName = fullName
    if (phoneNumber !== old.phoneNumber) changes.phoneNumber = phoneNumber
    const idNumberHmac = idNumber && computeIdNumberHmac(idNumber)
    if (idNumber && idNumberHmac && idNumberHmac !== old.idNumberHmac) {
      changes.idNumberHmac = idNumberHmac
      changes.idNumberLast4 = extractLast4Digits(idNumber)
    }
    if (Object.keys(changes).length === 0) return null
    // Another admin changed this field since the page was opened. Saving would bring back the old login or name.
    if (changes.fullName && isOld(input.shownName, old.fullName)) refuse('account.staleData')
    if (changes.phoneNumber && isOld(input.shownPhone, old.phoneNumber)) refuse('account.staleData')

    await updateUser(tx, accountId, changes)
    const { id, ipAddress, sessionToken } = admin
    // An admin who changes the own numbers stays logged in here
    if (changes.phoneNumber || changes.idNumberHmac) await deleteUserSessions(tx, accountId, sessionToken)
    if (changes.fullName) {
      const names = { oldName: old.fullName, newName: fullName }
      await recordAuditLog(tx, id, 'account_name_updated', { accountId, ...names }, ipAddress)
    }
    // Only that they changed: an audit entry can never be deleted
    if (changes.phoneNumber) await recordAuditLog(tx, id, 'account_phone_updated', { accountId }, ipAddress)
    if (changes.idNumberHmac) await recordAuditLog(tx, id, 'account_id_updated', { accountId }, ipAddress)
    return null
  })
}

const isOld = (shown: string | undefined, saved: string) => shown !== undefined && shown !== saved
