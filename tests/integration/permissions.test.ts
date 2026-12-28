import { clearCookies, redirectOf } from './setup/next-mocks'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ForbiddenPage from '@/app/403/page'
import AdminDashboardPage from '@/app/admin/dashboard/page'
import AdminNotFoundPage from '@/app/admin/not-found'
import GlobalNotFoundPage from '@/app/global-not-found'
import LoginPage from '@/app/login/page'
import HomePage from '@/app/page'
import StudentDashboardPage from '@/app/student/dashboard/page'
import TeacherDashboardPage from '@/app/teacher/dashboard/page'
import type { Role } from '@/generated/prisma/client'
import {
  createSession,
  dashboardPath,
  deleteUserSessions,
  requireAuth,
  requireRole,
  setSessionCookie,
} from '@/lib/auth'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { changeRole } from './setup/owner-db'

const ROLES: Role[] = ['ADMIN', 'TEACHER', 'STUDENT']
const EXPIRED = '/login?expired=1'
let count = 0

/** Creates a user, and logs in with the cookie of the test browser */
async function logInAs(role: Role) {
  count += 1
  const user = await db.user.create({
    data: {
      fullName: `مستخدم تجريبي ${count}`,
      phoneNumber: '0599000000',
      idNumberHmac: `hmac-${count}`,
      idNumberLast4: '0000',
      role,
    },
  })
  const { token } = await db.$transaction((tx) => createSession(tx, user.id, null, false))
  await setSessionCookie(token, false)
  return user
}

beforeEach(clearCookies)

describe('requireAuth', () => {
  it('returns the user of the session, without private data', async () => {
    const { id, fullName } = await logInAs('TEACHER')
    expect(await requireAuth()).toEqual({ user: { id, fullName, role: 'TEACHER' } })
  })

  it('redirects to the login page without a cookie', async () => {
    expect(await redirectOf(requireAuth)).toBe('/login')
    await setSessionCookie('', false)
    expect(await redirectOf(requireAuth)).toBe('/login')
  })

  it('redirects with the expired message for an unknown session', async () => {
    await setSessionCookie('0'.repeat(64), false)
    expect(await redirectOf(requireAuth)).toBe(EXPIRED)
  })

  it('redirects with the expired message after the session ends', async () => {
    const { id } = await logInAs('ADMIN')
    await db.session.update({ where: { userId: id }, data: { expiresAt: new Date(Date.now() + 60_000) } })
    expect(await redirectOf(requireAuth)).toBeNull()
    await db.session.update({ where: { userId: id }, data: { expiresAt: new Date(Date.now() - 1) } })
    expect(await redirectOf(requireAuth)).toBe(EXPIRED)
  })

  it('redirects with the expired message after a login on another device, or a deleted session', async () => {
    const { id } = await logInAs('STUDENT')
    await db.$transaction((tx) => createSession(tx, id, null, false))
    expect(await redirectOf(requireAuth)).toBe(EXPIRED)

    const other = await logInAs('STUDENT')
    await db.$transaction((tx) => deleteUserSessions(tx, other.id))
    expect(await redirectOf(requireAuth)).toBe(EXPIRED)
  })

  it.each(ROLES)('refuses a deactivated %s on the next request', async (role) => {
    const { id } = await logInAs(role)
    expect(await redirectOf(requireAuth)).toBeNull()
    await db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
    expect(await redirectOf(requireAuth)).toBe(EXPIRED)
  })
})

describe('requireRole', () => {
  const lists: Role[][] = [[], ['ADMIN'], ['TEACHER'], ['STUDENT'], ['ADMIN', 'TEACHER'], ROLES]
  const cases = lists.flatMap((allowed) => ROLES.map((role) => ({ role, allowed })))

  it.each(cases)('$role where $allowed may enter', async ({ role, allowed }) => {
    const user = { id: 'x', fullName: 'x', role }
    expect(await redirectOf(() => requireRole(user, allowed))).toBe(allowed.includes(role) ? null : '/403')
  })

  it('uses the role from the database, also when it changes during the session', async () => {
    const { id } = await logInAs('ADMIN')
    await changeRole(id, 'STUDENT')
    const { user } = await requireAuth()
    expect(await redirectOf(() => requireRole(user, ['ADMIN']))).toBe('/403')
  })
})

describe('the dashboards', () => {
  const pages: [Role, () => Promise<ReactNode>][] = [
    ['ADMIN', AdminDashboardPage],
    ['TEACHER', TeacherDashboardPage],
    ['STUDENT', StudentDashboardPage],
  ]
  const cases = pages.flatMap(([owner, page]) => ROLES.map((role) => ({ owner, page, role })))

  it.each(cases)('the page of the $owner for the $role', async ({ owner, page, role }) => {
    const user = await logInAs(role)
    if (role !== owner) {
      expect(await redirectOf(page)).toBe('/403')
      return
    }
    const html = renderToStaticMarkup(await page())
    expect(html).toContain(`${messages.dashboard.welcome} ${user.fullName}`)
    expect(html).toContain(`<nav aria-label="${messages.navigation.label}"`)
    expect(html).toContain(`href="${dashboardPath(role)}"`)
    expect(html).not.toContain(user.phoneNumber)
    expect(html).not.toContain(user.idNumberHmac)
  })

  it.each(pages)('the page of the %s has a link to the ready results only for admin', async (role, page) => {
    await logInAs(role)
    const html = renderToStaticMarkup(await page())
    const links = [...html.matchAll(/<a [^>]*href="\/admin\/ready-results"[^>]*>(.*?)<\/a>/g)].map((link) => link[1])
    expect(links).toHaveLength(role === 'ADMIN' ? 1 : 0)
    if (role === 'ADMIN') expect(links[0]).toMatch(/<svg .*النتائج الجاهزة/)
  })

  // question-bank-exams 2.2, 2.3, 13.1 and 13.3, practice-exams 1.1 and 6.1
  it.each<[Role, () => Promise<ReactNode>, string[]]>([
    ['ADMIN', AdminDashboardPage, ['/admin/question-bank', '/admin/exams', '/admin/exams?followUp=yes', '/admin/makeup-requests', '/admin/question-reports']],
    ['TEACHER', TeacherDashboardPage, ['/teacher/question-bank', '/teacher/exams']],
    ['STUDENT', StudentDashboardPage, ['/student/exams', '/student/practice']],
  ])('the page of the %s links to the questions, exams and practice exams', async (role, page, links) => {
    await logInAs(role)
    const html = renderToStaticMarkup(await page())
    for (const link of links) expect(html).toContain(`href="${link}"`)
  })

  it.each(pages)('the page of the %s needs a valid session', async (_owner, page) => {
    expect(await redirectOf(page)).toBe('/login')
    await setSessionCookie('0'.repeat(64), false)
    expect(await redirectOf(page)).toBe(EXPIRED)
  })
})

describe('the start page', () => {
  it.each(ROLES)('sends the %s to their dashboard', async (role) => {
    await logInAs(role)
    expect(await redirectOf(HomePage)).toBe(dashboardPath(role))
  })

  it('sends visitors to the login page', async () => {
    expect(await redirectOf(HomePage)).toBe('/login')
  })
})

describe('the 403 page', () => {
  it.each(ROLES)('shows the message and a link to the dashboard of the %s', async (role) => {
    await logInAs(role)
    const html = renderToStaticMarkup(await ForbiddenPage())
    expect(html).toContain(messages.auth.forbidden)
    expect(html).toContain(`href="${dashboardPath(role)}"`)
    expect(html).toContain(`<nav aria-label="${messages.navigation.label}"`)
  })

  it('needs a login', async () => {
    expect(await redirectOf(ForbiddenPage)).toBe('/login')
  })
})

describe('a page that does not exist', () => {
  const pages: [string, () => Promise<ReactNode>][] = [['anywhere', GlobalNotFoundPage], ['in the part of admin', AdminNotFoundPage]]

  it.each(pages)('has the navigation of the person who is logged in (%s)', async (_case, page) => {
    for (const role of page === AdminNotFoundPage ? ['ADMIN' as const] : ROLES) {
      await logInAs(role)
      const html = renderToStaticMarkup(await page())
      expect(html).toContain(messages.notFound.title)
      expect(html).toContain(`<nav aria-label="${messages.navigation.label}"`)
      expect(html).toContain(`href="${dashboardPath(role)}"`)
    }
  })

  // It is sent along with the refusal of an admin page, which has to be the same for every ID
  it('has no navigation of another role in the part of admin', async () => {
    for (const role of ['TEACHER', 'STUDENT'] as const) {
      await logInAs(role)
      expect(renderToStaticMarkup(await AdminNotFoundPage())).not.toContain('<nav')
    }
  })

  it.each(pages)('opens without a login, with an old session and without the database (%s)', async (_case, page) => {
    const open = async () => {
      const html = renderToStaticMarkup(await page())
      expect(html).toContain('href="/"')
      expect(html).not.toContain('<nav')
    }
    await open()
    await setSessionCookie('0'.repeat(64), false)
    await open()
    await logInAs('STUDENT')
    vi.spyOn(db.session, 'findUnique').mockRejectedValueOnce(new Error('down'))
    await open()
  })
})

describe('the login page', () => {
  const login = (query: { expired?: string } = {}) => LoginPage({ searchParams: Promise.resolve(query) })
  const render = async (query: { expired?: string }) => renderToStaticMarkup(await login(query))

  it('has only the phone number, the ID number and "remember me"', async () => {
    const names = [...(await render({})).matchAll(/<(?:input|select|textarea)\b[^>]* name="([^"]*)"/g)].map(([, name]) => name)
    expect(names).toEqual(['phoneNumber', 'idNumber', 'rememberMe'])
  })

  it.each(ROLES)('sends a %s who is logged in to their dashboard', async (role) => {
    const { id } = await logInAs(role)
    expect(await redirectOf(() => login())).toBe(dashboardPath(role))
    expect(await redirectOf(() => login({ expired: '1' }))).toBe(dashboardPath(role))

    // No endless redirects: a session that is not valid any more is the same as none
    await db.user.update({ where: { id }, data: { deactivatedAt: new Date() } })
    expect(await redirectOf(() => login({ expired: '1' }))).toBeNull()
  })

  it('shows the expired message only when it is asked to', async () => {
    expect(await render({ expired: '1' })).toContain(messages.auth.sessionExpired)
    const html = await render({})
    expect(html).toContain(messages.login.title)
    expect(html).not.toContain(messages.auth.sessionExpired)
  })
})
