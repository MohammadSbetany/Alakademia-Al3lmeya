import { clearCookies, redirectOf, setCookieHeader } from './setup/next-mocks'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ForbiddenPage from '@/app/403/page'
import { logoutUser } from '@/app/actions/auth'
import { GET as askSession } from '@/app/api/session/route'
import AdminDashboardPage from '@/app/admin/dashboard/page'
import StudentDashboardPage from '@/app/student/dashboard/page'
import TeacherDashboardPage from '@/app/teacher/dashboard/page'
import type { Role } from '@/generated/prisma/client'
import {
  readAccountSearch, readAttemptSearch, readClassSearch, readOfferingSearch, readStudentSearch, readTeacherSearch,
  saveAccountSearch, saveAttemptSearch, saveClassSearch, saveOfferingSearch, saveStudentSearch, saveTeacherSearch,
} from '@/lib/accounts'
import { createSession, readSessionCookie, requireAuth, setSessionCookie, validateSession } from '@/lib/auth'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { readQuestionSearch, saveQuestionSearch } from '@/lib/question-bank'
import { findSecrets } from './setup/no-secrets'
import { createUser, newPerson } from './setup/people'

async function logIn(role: Role = 'STUDENT') {
  const user = await createUser(newPerson(), { role })
  const { token } = await db.$transaction((tx) => createSession(tx, user.id, null, false))
  await setSessionCookie(token, false)
  return { user, token }
}

beforeEach(clearCookies)

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the question of an open page', () => {
  it('gives every role their own account ID, and nothing else', async () => {
    for (const role of ['ADMIN', 'TEACHER', 'STUDENT'] as const) {
      const { user } = await logIn(role)
      expect(await (await askSession()).json()).toEqual({ user: user.id })
    }
  })

  it('is sent to the login without a session, after a logout and after a deactivation', async () => {
    expect(await redirectOf(askSession)).toBe('/login')
    const { user, token } = await logIn()
    await redirectOf(logoutUser)
    expect(await redirectOf(askSession)).toBe('/login')
    await setSessionCookie(token, false)
    expect(await redirectOf(askSession)).toBe('/login?expired=1')
    const { user: gone } = await logIn()
    await db.user.update({ where: { id: gone.id }, data: { deactivatedAt: new Date() } })
    expect(await redirectOf(askSession)).toBe('/login?expired=1')
    expect(gone.id).not.toBe(user.id)
  })
})

describe('logout', () => {
  it('deletes the session, clears the cookie and goes to the login page', async () => {
    const other = await logIn()
    const { user, token } = await logIn()
    expect(await redirectOf(logoutUser)).toBe('/login')

    expect(await db.session.count({ where: { userId: user.id } })).toBe(0)
    expect(setCookieHeader()).toMatch(/^session=; .*Expires=Thu, 01 Jan 1970/)
    expect(await redirectOf(requireAuth)).toBe('/login')
    // Someone who copied the old token cannot use it, and other people stay logged in
    await setSessionCookie(token, false)
    expect(await redirectOf(requireAuth)).toBe('/login?expired=1')
    expect(await validateSession(other.token)).not.toBeNull()
  })

  it('forgets the searches for accounts and teachers, which can be a phone number', async () => {
    await logIn('ADMIN')
    await saveAccountSearch('0598887777')
    await saveTeacherSearch('0598887777')
    expect(await redirectOf(logoutUser)).toBe('/login')
    expect(await readAccountSearch()).toBe('')
    expect(await readTeacherSearch()).toBe('')
    expect(setCookieHeader()).not.toMatch(/-search=[^;]/)
    expect(setCookieHeader()).toMatch(/teacher-search=; Path=\/admin\/offerings; Expires=Thu, 01 Jan 1970/)
    expect(setCookieHeader()).toMatch(/account-search=; Path=\/admin\/accounts; Expires=Thu, 01 Jan 1970/)
  })

  it('forgets the searches for students', async () => {
    await logIn('ADMIN')
    await saveStudentSearch('c1', '0598887777')
    await saveClassSearch('c1', '0598887777')
    expect(await readStudentSearch('c1')).toBe('0598887777')
    // Another class does not get the text
    expect(await readStudentSearch('c2')).toBe('')
    expect(await redirectOf(logoutUser)).toBe('/login')
    expect(await readStudentSearch('c1')).toBe('')
    expect(await readClassSearch('c1')).toBe('')
    expect(setCookieHeader()).not.toMatch(/-search=[^;]/)
  })

  it('forgets the names that a teacher or admin searched in an offering or an exam', async () => {
    await logIn('TEACHER')
    await saveOfferingSearch('o1', 'word')
    await saveAttemptSearch('admin', 'e1', 'word')
    await saveAttemptSearch('teacher', 'e1', 'word')
    expect(await redirectOf(logoutUser)).toBe('/login')
    expect([await readOfferingSearch('o1'), await readAttemptSearch('admin', 'e1'), await readAttemptSearch('teacher', 'e1')]).toEqual(['', '', ''])
    expect(setCookieHeader()).not.toMatch(/-search=[^;]/)
  })

  it('forgets the searches in the question banks, which are parts of questions', async () => {
    await logIn('TEACHER')
    await saveQuestionSearch('admin', 'a', 'word')
    await saveQuestionSearch('teacher', 'b', 'word')
    expect(await redirectOf(logoutUser)).toBe('/login')
    expect(await readQuestionSearch('admin', 'a')).toBe('')
    expect(await readQuestionSearch('teacher', 'b')).toBe('')
    expect(setCookieHeader()).not.toMatch(/-search=[^;]/)
    for (const area of ['admin', 'teacher']) {
      const gone = `${area}-question-search=; Path=/${area}/question-bank; Expires=Thu, 01 Jan 1970`
      expect(setCookieHeader()).toContain(gone)
    }
  })

  it('also works twice, without a session and with an expired one', async () => {
    expect(await redirectOf(logoutUser)).toBe('/login')
    const { user } = await logIn()
    await db.session.update({ where: { userId: user.id }, data: { expiresAt: new Date(0) } })
    expect(await redirectOf(logoutUser)).toBe('/login')
    expect(await redirectOf(logoutUser)).toBe('/login')
    expect(await readSessionCookie()).toBeFalsy()
  })

  it('clears the cookie also when the database fails, without a secret in the log', async () => {
    const { token } = await logIn()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(db.session, 'deleteMany').mockImplementationOnce(() => {
      throw new Error(`no answer for ${token}`)
    })
    expect(await redirectOf(logoutUser)).toBe('/login')
    expect(await readSessionCookie()).toBeFalsy()
    expect(log).toHaveBeenCalledOnce()
    expect(findSecrets(log.mock.calls)).toEqual([])
  })
})

// Next.js decodes a new cookie twice before it renders the page after a redirect, and "50%" stopped it with an error
it('a search is saved without the sign %, whatever was typed', async () => {
  await saveAccountSearch('50% علي')
  await saveClassSearch('c1', '%41')
  await saveQuestionSearch('teacher', 'b', '100%، 😀')
  expect(setCookieHeader()).not.toContain('%')
  expect([await readAccountSearch(), await readClassSearch('c1'), await readQuestionSearch('teacher', 'b')])
    .toEqual(['50% علي', '%41', '100%، 😀'])
})

describe('the logout button', () => {
  it.each([
    ['ADMIN', AdminDashboardPage],
    ['TEACHER', TeacherDashboardPage],
    ['STUDENT', StudentDashboardPage],
    ['STUDENT', ForbiddenPage],
  ] as [Role, () => Promise<ReactNode>][])('is shown to the %s (%#)', async (role, page) => {
    await logIn(role)
    const html = renderToStaticMarkup(await page())
    expect(html).toMatch(new RegExp(`<button type="submit"[^>]*>${messages.navigation.logout}</button>`))
  })

  it('is on every page that needs a login, except the running exam (12.7)', () => {
    // `/` only redirects
    const withoutButton = ['page.tsx', 'login/page.tsx', 'exams/[id]/attempt/page.tsx']
    const app = join(import.meta.dirname, '../../src/app')
    const pages = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter((file) => /(^|\/)page\.tsx$/.test(file))
    const missing = pages.filter((file) => !/<(Navigation|LogoutButton)\b/.test(readFileSync(join(app, file), 'utf8')))
    expect(pages.length).toBeGreaterThan(withoutButton.length)
    expect(missing.sort()).toEqual(withoutButton.sort())
  })
})
