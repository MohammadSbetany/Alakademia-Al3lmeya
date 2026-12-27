import { recordAuditLog } from '@/lib/audit'
import { clearPhoneIdFailures, deleteUserSessions, issueActivationCode } from '@/lib/auth'
import { db } from '@/lib/db'
import { findLoginIdentity, savePasswordHash } from '@/lib/db/queries/users'
import { changeAccount, lockForChange, refuse, type ActingAdmin } from './change'
import type { AccountResult } from './form-rules'

/** Ends the password and the session, and returns a new activation code, which is shown once */
export async function resetLogin(
  admin: ActingAdmin,
  accountId: string
): Promise<AccountResult<{ code: string }>> {
  const identity = await findLoginIdentity(db, accountId)
  if (!identity) return { success: false, error: 'account.staleData' }
  const { phoneNumber, idNumberHmac } = identity

  return changeAccount(async (tx) => {
    // First, before any row is locked, like a login
    await clearPhoneIdFailures(tx, phoneNumber, idNumberHmac)
    const account = await lockForChange(tx, admin, accountId)
    // Another admin edited the account in the meantime, so the failures of the wrong number were cleared
    const same = account.phoneNumber === phoneNumber && account.idNumberHmac === idNumberHmac
    if (!same) refuse('account.staleData')
    // The code would not work
    if (!account.active) refuse('auth.accountInactive')

    const code = await issueActivationCode(tx, accountId)
    await savePasswordHash(tx, accountId, null)
    await deleteUserSessions(tx, accountId)
    await recordAuditLog(tx, admin.id, 'password_reset', { accountId }, admin.ipAddress)
    return { code }
  })
}
