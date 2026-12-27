import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { runAfterCommit, type AfterCommit } from '@/lib/db/after-commit'
import { hasSession } from '@/lib/db/queries/sessions'
import { lockAccounts, type LockedAccount } from '@/lib/db/queries/users'
import type { MessageKey } from '@/lib/i18n'
import type { AccountError, AccountField, AccountResult } from './form-rules'

/** The admin who makes a change, and where the request came from. The token is a secret: never log it. */
export type ActingAdmin = { id: string; ipAddress: string | null; sessionToken?: string }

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
 * It locks all rows with one call of lockAccounts. Another order could deadlock with another admin.
 * `afterCommit` runs when these rows are free again, so it may start a change of the academic structure.
 */
export async function changeAccount<T>(
  work: (tx: Prisma.TransactionClient, afterCommit: AfterCommit) => Promise<T>
): Promise<AccountResult<T>> {
  const afterCommit: AfterCommit = []
  let data: T
  try {
    // ReadCommitted: after waiting for a row, the change must see what the other one saved
    data = await db.$transaction((tx) => work(tx, afterCommit), { isolationLevel: 'ReadCommitted' })
  } catch (error) {
    if (error instanceof Refusal) return error.answer
    // The ID number is the only unique value of a user. The database decides, also for parallel requests.
    if ((error as { code?: unknown }).code === 'P2002') {
      return { success: false, error: 'account.idNumberTaken', field: 'idNumber' }
    }
    throw error
  }
  await runAfterCommit(afterCommit)
  return { success: true, data }
}

/** The rows of the acting admin and of the selected account. The change must not go on without them. */
export async function lockForChange(
  tx: Prisma.TransactionClient,
  admin: ActingAdmin,
  accountId: string
): Promise<LockedAccount> {
  const accounts = await lockAccounts(tx, [admin.id, accountId])
  await requireActiveAdmin(tx, accounts, admin)
  return accounts.find(({ id }) => id === accountId) ?? refuse('account.staleData')
}

/**
 * The session was checked before the lock. Since then the admin may have been deactivated, or another
 * admin changed the numbers of this login because someone else uses it. Both ended every session.
 * A newer login only replaces the session, and does not stop the change.
 */
export async function requireActiveAdmin(
  tx: Prisma.TransactionClient,
  accounts: LockedAccount[],
  admin: ActingAdmin
): Promise<void> {
  const row = accounts.find(({ id }) => id === admin.id)
  if (!row?.active || row.role !== 'ADMIN') refuse('auth.sessionExpired')
  if (admin.sessionToken && !(await hasSession(tx, admin.id))) refuse('auth.sessionExpired')
}
