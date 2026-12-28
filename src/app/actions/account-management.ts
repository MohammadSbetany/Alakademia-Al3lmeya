'use server'

import { refresh } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import * as accounts from '@/lib/accounts'
import type { AccountError, AccountResult, ActingAdmin, CreatedAccount } from '@/lib/accounts'
import { readSessionCookie, requireAuth, requireRole } from '@/lib/auth'
import { asForm } from '@/lib/http/as-form'
import { getTrustedIpAddress, logUnexpectedError } from '@/lib/security'

// A field that is missing, or that is a file, counts as empty
const anyText = z.string().catch('')
/** Also empty when nobody can have typed it: normalizeName() is slow with a very long text */
const text = z.string().max(1_000).catch('')

const STALE: AccountError = { success: false, error: 'account.staleData' }

export async function searchAccounts(raw: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const form = asForm(raw)

  const showAll = form.has('all')
  await accounts.saveAccountSearch(showAll ? '' : anyText.parse(form.get('search')))
  // A new search starts on the first page
  const { role, status } = accounts.readListView(showAll ? {} : Object.fromEntries(form))
  redirect(accounts.accountListPath({ role, status }))
}

const newAccountForm = z.object({ fullName: text, phoneNumber: text, idNumber: text, role: text })

export async function createAccount(
  _previous: AccountResult<CreatedAccount> | null,
  raw: FormData
): Promise<AccountResult<CreatedAccount>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const form = asForm(raw)

  const input = newAccountForm.parse(Object.fromEntries(form))
  return run('Creating an account failed:', user.id, (admin) => accounts.createAccount(admin, input))
}

// The ID comes from a hidden field, so it is checked like everything else from the browser
const shown = z.string().optional().catch(undefined)
const editForm = z.object({
  id: z.uuid(),
  fullName: text,
  phoneNumber: text,
  idNumber: text,
  shownName: shown,
  shownPhone: shown,
})

export async function editAccount(
  _previous: AccountResult<null> | null,
  raw: FormData
): Promise<AccountResult<null>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const form = asForm(raw)

  const input = editForm.safeParse(Object.fromEntries(form))
  if (!input.success) return STALE
  return run('Editing an account failed:', user.id, (admin) => accounts.editAccount(admin, input.data))
}

export async function deactivateAccount(accountId: string): Promise<AccountResult<null>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const id = z.uuid().safeParse(accountId)
  if (!id.success) return STALE
  return run('Deactivating an account failed:', user.id, (admin) => accounts.deactivateAccount(admin, id.data))
}

export async function reactivateAccount(accountId: string): Promise<AccountResult<null>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const id = z.uuid().safeParse(accountId)
  if (!id.success) return STALE
  return run('Reactivating an account failed:', user.id, (admin) => accounts.reactivateAccount(admin, id.data))
}

// When the database fails or is too slow, nothing is saved, and the page stays usable
async function run<T>(
  what: string,
  adminId: string,
  change: (admin: ActingAdmin) => Promise<AccountResult<T>>
): Promise<AccountResult<T>> {
  const ipAddress = getTrustedIpAddress(await headers())
  const sessionToken = await readSessionCookie()
  try {
    const result = await change({ id: adminId, ipAddress, sessionToken })
    // The open page shows the new data
    if (result.success) refresh()
    return result
  } catch (error) {
    logUnexpectedError(what, error)
    return { success: false, error: 'auth.busy' }
  }
}
