'use server'

import { refresh } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import * as accounts from '@/lib/accounts'
import type { AccountError, AccountResult, ActingAdmin, CreatedAccount } from '@/lib/accounts'
import { requireAuth, requireRole } from '@/lib/auth'
import { getTrustedIpAddress, logUnexpectedError } from '@/lib/security'

// A field that is missing, or that is a file, counts as empty
const text = z.string().catch('')

const STALE: AccountError = { success: false, error: 'account.staleData' }

export async function searchAccounts(form: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const showAll = form.has('all')
  await accounts.saveAccountSearch(showAll ? '' : text.parse(form.get('search')))
  // A new search starts on the first page
  const { role, status } = accounts.readListView(showAll ? {} : Object.fromEntries(form))
  redirect(accounts.accountListPath({ role, status }))
}

const newAccountForm = z.object({ fullName: text, phoneNumber: text, idNumber: text, role: text })

/** The answer holds the activation code. It is only for the page that asked, and is never saved or logged. */
export async function createAccount(
  _previous: AccountResult<CreatedAccount> | null,
  form: FormData
): Promise<AccountResult<CreatedAccount>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const input = newAccountForm.parse(Object.fromEntries(form))
  return refreshed(await run('Creating an account failed:', user.id, (admin) => accounts.createAccount(admin, input)))
}

// The ID comes from a hidden field, so it is checked like everything else from the browser
const editForm = z.object({ id: z.uuid(), fullName: text, phoneNumber: text, idNumber: text })

export async function editAccount(
  _previous: AccountResult<null> | null,
  form: FormData
): Promise<AccountResult<null>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const input = editForm.safeParse(Object.fromEntries(form))
  if (!input.success) return STALE
  return refreshed(
    await run('Editing an account failed:', user.id, (admin) => accounts.editAccount(admin, input.data))
  )
}

export async function deactivateAccount(accountId: string): Promise<AccountResult<null>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const id = z.uuid().safeParse(accountId)
  if (!id.success) return STALE
  return refreshed(
    await run('Deactivating an account failed:', user.id, (admin) => accounts.deactivateAccount(admin, id.data))
  )
}

export async function reactivateAccount(accountId: string): Promise<AccountResult<null>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const id = z.uuid().safeParse(accountId)
  if (!id.success) return STALE
  return refreshed(
    await run('Reactivating an account failed:', user.id, (admin) => accounts.reactivateAccount(admin, id.data))
  )
}

/**
 * The answer holds the new activation code, like the one of createAccount. The page is not refreshed:
 * after a reset of the own login, a refresh would go to the login page before the code was read.
 */
export async function resetLogin(accountId: string): Promise<AccountResult<{ code: string }>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const id = z.uuid().safeParse(accountId)
  if (!id.success) return STALE
  return run('Resetting a login failed:', user.id, (admin) => accounts.resetLogin(admin, id.data))
}

// When the database fails or is too slow, nothing is saved, and the page stays usable
async function run<T>(
  what: string,
  adminId: string,
  change: (admin: ActingAdmin) => Promise<AccountResult<T>>
): Promise<AccountResult<T>> {
  const ipAddress = getTrustedIpAddress(await headers())
  try {
    return await change({ id: adminId, ipAddress })
  } catch (error) {
    logUnexpectedError(what, error)
    return { success: false, error: 'auth.busy' }
  }
}

/** After a saved change, the open page shows the new data */
function refreshed<T>(result: AccountResult<T>): AccountResult<T> {
  if (result.success) refresh()
  return result
}
