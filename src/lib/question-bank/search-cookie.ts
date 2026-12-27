import { cookies } from 'next/headers'
import { env } from '@/lib/config/env'

// The search words are parts of questions, so they are not in the URL: logs and the browser history keep URLs (12.7)
const COOKIES = {
  admin: { name: 'admin-question-search', path: '/admin/question-bank' },
  teacher: { name: 'teacher-question-search', path: '/teacher/question-bank' },
}
type Area = keyof typeof COOKIES

const MAX_LENGTH = 100
const HOUR_SECONDS = 60 * 60

/** Whole characters, because half of one cannot be in a cookie */
const clean = (search: string) => [...search.toWellFormed()].slice(0, MAX_LENGTH).join('').trim()

/** The search in this bank. The search in another bank does not go on here */
export async function readQuestionSearch(area: Area, subjectId: string): Promise<string> {
  const value = (await cookies()).get(COOKIES[area].name)?.value ?? ''
  return value.startsWith(`${subjectId} `) ? clean(value.slice(subjectId.length + 1)) : ''
}

/** An empty text ends the search. Only in a Server Action */
export async function saveQuestionSearch(area: Area, subjectId: string, search: string): Promise<void> {
  const text = clean(search)
  if (!text) return deleteSearch(area)
  ;(await cookies()).set({
    ...COOKIES[area],
    value: `${subjectId} ${text}`,
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: HOUR_SECONDS,
  })
}

async function deleteSearch(area: Area): Promise<void> {
  ;(await cookies()).delete(COOKIES[area])
}

/** At the logout (12.8). Only in a Server Action */
export async function deleteQuestionSearches(): Promise<void> {
  await deleteSearch('admin')
  await deleteSearch('teacher')
}
