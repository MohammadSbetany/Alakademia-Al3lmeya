import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { lockAccounts, type LockedAccount } from '@/lib/db/queries/users'
import type { MessageKey } from '@/lib/i18n'
import type { AccountError, AccountField, AccountResult } from './form-rules'

/** The admin who makes a change, and where the request came from */
export type ActingAdmin = { id: string; ipAddress: string | null }

class Refusal extends Error {
  // Not `constructor(readonly answer)`: Node.js runs the scripts, which import this file, without that syntax
  readonly answer: AccountError
  constructor(answer: AccountError) {
    super('refused')
    this.answer = answer
  }
}

/** Ends the change with a message for the admin. Nothing is saved. */
export function refuse(error: MessageKey, field?: AccountField): never {
  throw new Refusal({ success: false, error, ...(field && { field }) })
}

/**
 * Every change of an account runs in here, in one transaction with its audit entry.
 * Order of the locks: first the key of clearPhoneIdFailures, if it is needed, then one call of
 * lockAccounts for all rows. Another order could deadlock with a login or with another admin.
 */
export async function changeAccount<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<AccountResult<T>> {
  try {
    // ReadCommitted: after waiting for a row, the change must see what the other one saved
    return { success: true, data: await db.$transaction(work, { isolationLevel: 'ReadCommitted' }) }
  } catch (error) {
    if (error instanceof Refusal) return error.answer
    // The ID number is the only unique value of a user. The database decides, also for parallel requests.
    if ((error as { code?: unknown }).code === 'P2002') {
      return { success: false, error: 'account.idNumberTaken', field: 'idNumber' }
    }
    throw error
  }
}

/** The rows of the acting admin and of the selected account. The change must not go on without them. */
export async function lockForChange(
  tx: Prisma.TransactionClient,
  admin: ActingAdmin,
  accountId: string
): Promise<LockedAccount> {
  const accounts = await lockAccounts(tx, [admin.id, accountId])
  requireActiveAdmin(accounts, admin)
  return accounts.find(({ id }) => id === accountId) ?? refuse('account.staleData')
}

/** The session was checked before the lock, so the admin may have been deactivated since */
export function requireActiveAdmin(accounts: LockedAccount[], admin: ActingAdmin): void {
  const row = accounts.find(({ id }) => id === admin.id)
  if (!row?.active || row.role !== 'ADMIN') refuse('auth.sessionExpired')
}
