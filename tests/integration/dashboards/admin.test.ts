import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToReadableStream } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminDashboardPage from '@/app/admin/dashboard/page'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import * as operations from '@/lib/operations'
import { newRequest, school } from '../exams/world'
import { logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/admin/dashboard',
}))
vi.mock('@/lib/operations', async (original) => ({ ...(await original<typeof operations>()), currentAlarms: vi.fn(async () => []) }))

const texts = messages.dashboard

/** With the parts that load later */
async function page() {
  const stream = await renderToReadableStream(await AdminDashboardPage())
  await stream.allReady
  return new Response(stream).text()
}
/** The rows of "needs you today": address and number. The card of the same page has no number alone */
const needs = (html: string) =>
  [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*><span class="min-w-0[^>]*>(?:(?!<\/a>).)*tabular-nums">(\d+)<\/span><\/a>/g)].map(([, href, count]) => [href, count])

beforeEach(async () => {
  clearCookies()
  await logInAs('ADMIN')
})
afterEach(() => vi.mocked(operations.currentAlarms).mockResolvedValue([]))

describe('the main page of admin', () => {
  it('says that nothing waits, but not beside an alarm', async () => {
    const html = await page()
    expect(needs(html)).toEqual([])
    expect(html).toContain(texts.nothing)
    vi.mocked(operations.currentAlarms).mockResolvedValue([{ name: 'backup', since: new Date() }])
    const alarmed = await page()
    expect(alarmed).toContain(messages.siteStatus.notice)
    expect(alarmed).not.toContain(texts.nothing)
  })

  it('shows only what has a number above zero, with a link to its list', async () => {
    const s = await school(2)
    await newRequest(s, s.students[0])
    await newRequest(s, s.students[1])
    const html = await page()
    // The two official exams have no dates yet
    expect(needs(html)).toEqual([['/admin/makeup-requests', '2'], ['/admin/exams?followUp=yes', '2']])
    expect(html).not.toContain(texts.nothing)
    expect(findSecrets(html)).toEqual([])
    await db.makeupRequest.updateMany({ data: { decision: 'REJECTED', decidedAt: new Date(), decidedById: s.admin } })
    expect(needs(await page())).toEqual([['/admin/exams?followUp=yes', '2']])
  })

  it('has every section once in a group, each with an icon of its own', async () => {
    const html = await page()
    expect([...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map(([, title]) => title))
      .toEqual([texts.needsYou, ...Object.values(texts.group)])
    const cards = [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*><span class="rounded-full[^>]*><svg [^>]*><path d="([^"]*)"/g)]
    expect(cards.map(([, href]) => href).sort()).toEqual([
      '/admin/academic-years', '/admin/accounts', '/admin/books', '/admin/classes', '/admin/continued-warnings', '/admin/exams', '/admin/exams?followUp=yes',
      '/admin/grades/decisions', '/admin/grades/release?ready=1', '/admin/grades/results', '/admin/lectures', '/admin/lectures/missing',
      '/admin/makeup-requests', '/admin/question-bank', '/admin/question-reports', '/admin/ready-results', '/admin/recitations',
      '/admin/site-status', '/admin/subjects', '/admin/waiting',
    ])
    expect(new Set(cards.map(([, , icon]) => icon)).size).toBe(cards.length)
  })

  it('is only for admins', async () => {
    for (const role of ['TEACHER', 'STUDENT'] as const) {
      clearCookies()
      await logInAs(role)
      expect(await redirectOf(AdminDashboardPage)).toBe('/403')
    }
  })
})
