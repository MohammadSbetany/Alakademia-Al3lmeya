import { cookies } from 'next/headers'
import { env } from '@/lib/config/env'
import { fromCookie, normalizeName, toCookie } from '@/lib/security'

// The search text can be a phone number, so it is not in the URL: logs and the browser history keep URLs
const ACCOUNTS = { name: 'account-search', path: '/admin/accounts' }
const TEACHERS = { name: 'teacher-search', path: '/admin/offerings' }
// Both for one class only: the value starts with its ID, so another class does not get the text
const NEW_STUDENTS = { name: 'student-search', path: '/admin/classes' }
const CLASS_STUDENTS = { name: 'class-search', path: '/admin/classes' }
// The names of students, for one offering of a teacher or one exam only
const OFFERING_STUDENTS = { name: 'offering-search', path: '/teacher/offerings' }
const ATTEMPTS = {
  admin: { name: 'admin-attempt-search', path: '/admin/exams' },
  teacher: { name: 'teacher-attempt-search', path: '/teacher/exams' },
}
const MAX_LENGTH = 100
/** What is typed, with invisible signs and extra spaces. Cut before normalizeName(), which is slow with a very long text */
const MAX_TYPED = 1_000
const clean = (typed: string) => normalizeName(typed.slice(0, MAX_TYPED)).slice(0, MAX_LENGTH)
const HOUR_SECONDS = 60 * 60

async function read({ name }: typeof ACCOUNTS): Promise<string> {
  return clean(fromCookie((await cookies()).get(name)?.value))
}

/** An empty text ends the search */
async function save(cookie: typeof ACCOUNTS, value: string): Promise<void> {
  const cookieStore = await cookies()
  if (!value) {
    cookieStore.delete(cookie)
    return
  }
  cookieStore.set({
    ...cookie,
    value: toCookie(value),
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: HOUR_SECONDS,
  })
}

export const readAccountSearch = () => read(ACCOUNTS)
export const readTeacherSearch = () => read(TEACHERS)
// Only in a Server Action
export const saveAccountSearch = (search: string) => save(ACCOUNTS, clean(search))
export const saveTeacherSearch = (search: string) => save(TEACHERS, clean(search))

async function readFor(cookie: typeof ACCOUNTS, id: string): Promise<string> {
  const value = fromCookie((await cookies()).get(cookie.name)?.value)
  return value.startsWith(`${id} `) ? clean(value.slice(id.length)) : ''
}

async function saveFor(cookie: typeof ACCOUNTS, id: string, search: string): Promise<void> {
  const text = clean(search)
  await save(cookie, text && `${id} ${text}`)
}

export const readStudentSearch = (classId: string) => readFor(NEW_STUDENTS, classId)
export const readClassSearch = (classId: string) => readFor(CLASS_STUDENTS, classId)
export const saveStudentSearch = (classId: string, search: string) => saveFor(NEW_STUDENTS, classId, search)
export const saveClassSearch = (classId: string, search: string) => saveFor(CLASS_STUDENTS, classId, search)

export const readOfferingSearch = (offeringId: string) => readFor(OFFERING_STUDENTS, offeringId)
export const saveOfferingSearch = (offeringId: string, search: string) => saveFor(OFFERING_STUDENTS, offeringId, search)
export const readAttemptSearch = (area: keyof typeof ATTEMPTS, examId: string) => readFor(ATTEMPTS[area], examId)
export const saveAttemptSearch = (area: keyof typeof ATTEMPTS, examId: string, search: string) => saveFor(ATTEMPTS[area], examId, search)

/** At the logout: the next person may use the same browser. Only in a Server Action */
export async function deletePersonSearches(): Promise<void> {
  for (const cookie of [ACCOUNTS, TEACHERS, NEW_STUDENTS, CLASS_STUDENTS, OFFERING_STUDENTS, ATTEMPTS.admin, ATTEMPTS.teacher]) await save(cookie, '')
}
