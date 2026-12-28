'use server'

import { refresh } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { changeInput } from '@/lib/academics/input'
import * as accounts from '@/lib/accounts'
import type { AccountError, AccountResult, ActingAdmin, CreatedAccount, ManyCreated, SaveResult } from '@/lib/accounts'
import { readSessionCookie, requireAuth, requireRole } from '@/lib/auth'
import { asForm } from '@/lib/http/as-form'
import { getTrustedIpAddress, logUnexpectedError } from '@/lib/security'

// A field that is missing, or that is a file, counts as empty
const anyText = z.string().catch('')
/** Also empty when nobody can have typed it: normalizeName() is slow with a very long text */
const text = z.string().max(1_000).catch('')

/** The warnings that admin confirmed. Anything else counts as none, and the warnings come again */
const confirmedOf = (form: FormData): string[] => changeInput.confirmed.catch([]).parse(form.getAll('confirmed'))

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
  _previous: SaveResult<CreatedAccount> | null,
  raw: FormData
): Promise<SaveResult<CreatedAccount>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const form = asForm(raw)

  const input = newAccountForm.parse(Object.fromEntries(form))
  return run('Creating an account failed:', user.id, (admin) => accounts.createAccount(admin, input, confirmedOf(form)))
}

// The browser sends each line end as two signs, so a text that is short enough can arrive twice as long.
// createManyAccounts() counts exactly
const manyAccountsForm = z.object({ text: z.string().max(2 * accounts.MAX_PASTE_LENGTH), role: text })

/** The text has ID numbers. It comes in a FormData, because Next.js prints other arguments in development */
export async function createManyAccounts(raw: FormData): Promise<SaveResult<ManyCreated>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const form = asForm(raw)

  const input = manyAccountsForm.safeParse({ text: form.get('text') ?? '', role: form.get('role') })
  if (!input.success) return { success: false, error: 'accounts.many.tooLong' }
  const data = { ...input.data, text: input.data.text.replaceAll('\r\n', '\n') }
  return run('Creating many accounts failed:', user.id, (admin) => accounts.createManyAccounts(admin, data, confirmedOf(form)))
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
  _previous: SaveResult<null> | null,
  raw: FormData
): Promise<SaveResult<null>> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])
  const form = asForm(raw)

  const input = editForm.safeParse(Object.fromEntries(form))
  if (!input.success) return STALE
  return run('Editing an account failed:', user.id, (admin) =>
    accounts.editAccount(admin, input.data, confirmedOf(form))
  )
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
async function run<R extends SaveResult<unknown>>(
  what: string,
  adminId: string,
  change: (admin: ActingAdmin) => Promise<R>
): Promise<R | AccountError> {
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
