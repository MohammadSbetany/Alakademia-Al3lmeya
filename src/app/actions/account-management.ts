'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { accountListPath, readListView, saveAccountSearch } from '@/lib/accounts'
import { requireAuth, requireRole } from '@/lib/auth'

// A field that is missing, or that is a file, counts as empty
const text = z.string().catch('')

export async function searchAccounts(form: FormData): Promise<void> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const showAll = form.has('all')
  await saveAccountSearch(showAll ? '' : text.parse(form.get('search')))
  // A new search starts on the first page
  const { role, status } = readListView(showAll ? {} : Object.fromEntries(form))
  redirect(accountListPath({ role, status }))
}
