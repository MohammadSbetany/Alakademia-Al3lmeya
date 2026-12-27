import { cookies } from 'next/headers'
import { env } from '@/lib/config/env'
import { normalizeName } from '@/lib/security'

// The search text can be a phone number, so it is not in the URL: logs and the browser history keep URLs
const ACCOUNTS = { name: 'account-search', path: '/admin/accounts' }
const TEACHERS = { name: 'teacher-search', path: '/admin/offerings' }
const MAX_LENGTH = 100
const HOUR_SECONDS = 60 * 60

async function read({ name }: typeof ACCOUNTS): Promise<string> {
  const value = (await cookies()).get(name)?.value ?? ''
  return normalizeName(value).slice(0, MAX_LENGTH)
}

/** An empty text ends the search */
async function save(cookie: typeof ACCOUNTS, search: string): Promise<void> {
  const cookieStore = await cookies()
  const value = normalizeName(search).slice(0, MAX_LENGTH)
  if (!value) {
    cookieStore.delete(cookie)
    return
  }
  cookieStore.set({
    ...cookie,
    value,
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: HOUR_SECONDS,
  })
}

export const readAccountSearch = () => read(ACCOUNTS)
export const readTeacherSearch = () => read(TEACHERS)
// Only in a Server Action
export const saveAccountSearch = (search: string) => save(ACCOUNTS, search)
export const saveTeacherSearch = (search: string) => save(TEACHERS, search)
