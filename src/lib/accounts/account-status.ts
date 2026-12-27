import { placeAfter } from '@/lib/academics/later-specs'
import { recordAuditLog } from '@/lib/audit'
import { deleteUserSessions } from '@/lib/auth'
import { lockAccounts, updateUser } from '@/lib/db/queries/users'
import { changeAccount, lockForChange, refuse, requireActiveAdmin, type ActingAdmin } from './change'
import type { AccountResult } from './form-rules'

/** Ends the sessions and refuses new logins. Nothing else of the user is changed or deleted. */
export function deactivateAccount(admin: ActingAdmin, accountId: string): Promise<AccountResult<null>> {
  return changeAccount(async (tx) => {
    // All admins, so two admins who deactivate each other at the same time cannot both succeed
    const accounts = await lockAccounts(tx, [admin.id, accountId], { allAdmins: true })
    const account = accounts.find(({ id }) => id === accountId) ?? refuse('account.staleData')
    if (account.id === admin.id) refuse('account.cannotDeactivateSelf')
    const others = accounts.filter(({ id, role, active }) => role === 'ADMIN' && active && id !== account.id)
    if (account.role === 'ADMIN' && others.length === 0) refuse('account.cannotDeactivateLastAdmin')
    await requireActiveAdmin(tx, accounts, admin)
    // The second of two equal requests keeps the first date
    if (!account.active) return null

    await updateUser(tx, accountId, { deactivatedAt: new Date() })
    await deleteUserSessions(tx, accountId)
    await recordAuditLog(tx, admin.id, 'account_deactivated', { accountId }, admin.ipAddress)
    return null
  })
}

/** The user can log in again with the same phone and ID number */
export function reactivateAccount(admin: ActingAdmin, accountId: string): Promise<AccountResult<null>> {
  return changeAccount(async (tx, afterCommit) => {
    const account = await lockForChange(tx, admin, accountId)
    if (account.active) return null

    await updateUser(tx, accountId, { deactivatedAt: null })
    await recordAuditLog(tx, admin.id, 'account_reactivated', { accountId }, admin.ipAddress)
    if (account.role === 'STUDENT') await placeAfter({ clock: () => new Date(), afterCommit }, [accountId])
    return null
  })
}
