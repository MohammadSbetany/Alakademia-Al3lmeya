import { cookies } from 'next/headers'
import { env } from '@/lib/config/env'
import { normalizeName } from '@/lib/security'

// The search text can be a phone number, so it is not in the URL: logs and the browser history keep URLs
const COOKIE = { name: 'account-search', path: '/admin/accounts' }
const MAX_LENGTH = 100
const HOUR_SECONDS = 60 * 60

export async function readAccountSearch(): Promise<string> {
  const value = (await cookies()).get(COOKIE.name)?.value ?? ''
  return normalizeName(value).slice(0, MAX_LENGTH)
}

/** Only in a Server Action. An empty text ends the search. */
export async function saveAccountSearch(search: string): Promise<void> {
  const cookieStore = await cookies()
  const value = normalizeName(search).slice(0, MAX_LENGTH)
  if (!value) {
    cookieStore.delete(COOKIE)
    return
  }
  cookieStore.set({
    ...COOKIE,
    value,
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: HOUR_SECONDS,
  })
}
