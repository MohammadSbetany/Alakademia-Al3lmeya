import { cookies } from 'next/headers'
import { env } from '@/lib/config/env'
import { fromCookie, toCookie } from '@/lib/security'

// The search words are parts of questions, so they are not in the URL: logs and the browser history keep URLs (12.7)
const COOKIES = {
  admin: { name: 'admin-question-search', path: '/admin/question-bank' },
  teacher: { name: 'teacher-question-search', path: '/teacher/question-bank' },
  // The bank on the page that adds questions to an exam
  adminExam: { name: 'admin-exam-search', path: '/admin/exams' },
  teacherExam: { name: 'teacher-exam-search', path: '/teacher/exams' },
}
type Area = keyof typeof COOKIES

const MAX_LENGTH = 100
const HOUR_SECONDS = 60 * 60

/** Whole characters, because half of one cannot be in a cookie */
const clean = (search: string) => [...search.toWellFormed()].slice(0, MAX_LENGTH).join('').trim()

/** `id`: the subject of the bank, or the exam. The search of another one does not go on here */
export async function readQuestionSearch(area: Area, id: string): Promise<string> {
  const value = fromCookie((await cookies()).get(COOKIES[area].name)?.value)
  return value.startsWith(`${id} `) ? clean(value.slice(id.length + 1)) : ''
}

/** An empty text ends the search. Only in a Server Action */
export async function saveQuestionSearch(area: Area, id: string, search: string): Promise<void> {
  const text = clean(search)
  if (!text) return deleteSearch(area)
  ;(await cookies()).set({
    ...COOKIES[area],
    value: toCookie(`${id} ${text}`),
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: HOUR_SECONDS,
  })
}

async function deleteSearch(area: Area): Promise<void> {
  ;(await cookies()).delete(COOKIES[area])
}

/** At the logout (12.8) and at a login. Only in a Server Action */
export async function deleteQuestionSearches(): Promise<void> {
  for (const area of Object.keys(COOKIES) as Area[]) await deleteSearch(area)
}
