import '../setup/next-mocks'
import type { ReactNode } from 'react'
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminDashboardPage from '@/app/admin/dashboard/page'
import SiteStatusPage from '@/app/admin/site-status/page'
import { AlarmNotice } from '@/components/operations/AlarmNotice'
import { SiteStatus } from '@/components/operations/SiteStatus'
import { db } from '@/lib/db'
import * as queries from '@/lib/db/queries/operations'
import { formatDateTime, messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'

// The real functions, with their calls recorded
vi.mock('@/lib/db/queries/operations', { spy: true })

const facts = vi.mocked(queries.readAlarmFacts)
const texts = messages.siteStatus
const NAMES = Object.keys(texts.alarm) as (keyof typeof texts.alarm)[]
const MINUTE = 60_000
const memory = globalThis as typeof globalThis & {
  siteAlarms: { since: object; answer?: object }; lastErrors?: number[]; missingAddress?: { at: number; loggedAt: number }
}

/** Everything of the page, also the parts that come later */
async function html(node: ReactNode): Promise<string> {
  const stream = await renderToReadableStream(node)
  await stream.allReady
  return new Response(stream).text()
}

beforeEach(() => {
  memory.siteAlarms.since = {}
  memory.siteAlarms.answer = undefined
  memory.lastErrors = undefined
  memory.missingAddress = undefined
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const now = new Date()
  facts.mockReset().mockResolvedValue({ failuresSince: null, addressLockSince: null, adminLockSince: null, backupAt: now, cleanupAt: now })
})
afterAll(() => vi.restoreAllMocks())

const oldBackup = async (backupAt: Date) => facts.mockResolvedValue({ ...(await facts(db, new Date())), backupAt })

describe('the page', () => {
  itIsOnlyForAdmins(SiteStatusPage, async () => expect(facts).not.toHaveBeenCalled())

  it('shows an admin all six alarms as good', async () => {
    await logInAs('ADMIN')
    const page = await html(await SiteStatusPage())
    expect(page).toContain(`>${texts.title}</h1>`)
    for (const name of NAMES) expect(page).toContain(`>${texts.alarm[name]}</h2>`)
    expect(page.split(`>${texts.good}<`)).toHaveLength(7)
    for (const name of NAMES) expect(page).not.toContain(texts.whatToDo[name])
  })
})

describe('the list', () => {
  const list = async () => renderToStaticMarkup(await SiteStatus())

  it('shows one alarm with its time and what to do', async () => {
    const backupAt = new Date(Date.now() - 200 * MINUTE)
    await oldBackup(backupAt)
    const page = await list()
    expect(page).toContain(`تنبيه منذ ${formatDateTime(new Date(backupAt.getTime() + 180 * MINUTE))}`)
    expect(page.match(/تنبيه منذ/g)).toHaveLength(1)
    expect(page.split(`>${texts.good}<`)).toHaveLength(6)
    expect(NAMES.filter((name) => page.includes(texts.whatToDo[name]))).toEqual(['backup'])
  })

  it('shows all six', async () => {
    const old = new Date(Date.now() - 300 * MINUTE)
    facts.mockResolvedValue({ failuresSince: old, addressLockSince: null, adminLockSince: old, backupAt: null, cleanupAt: old })
    memory.lastErrors = Array(10).fill(Date.now())
    memory.missingAddress = { at: Date.now(), loggedAt: Date.now() }
    const page = await list()
    expect(page.match(/تنبيه منذ/g)).toHaveLength(6)
    expect(page).not.toContain(`>${texts.good}<`)
    expect(NAMES.filter((name) => page.includes(texts.whatToDo[name]))).toEqual(NAMES)
  })

  it('asks each time, and says when the alarms cannot be read', async () => {
    await list()
    await list()
    expect(facts).toHaveBeenCalledTimes(2)
    facts.mockRejectedValue(new Error('x'))
    const page = await list()
    expect(page).toContain(texts.unreadable)
    expect(page).not.toContain(texts.good)
  })
})

describe('the dashboard', () => {
  const NOTICE = new RegExp(`<a [^>]*href="/admin/site-status"[^>]*><svg .*?</svg>${texts.notice}</a>`)

  it('shows the line with its link only while an alarm is active, and always the card', async () => {
    await logInAs('ADMIN')
    const good = await html(await AdminDashboardPage())
    expect(good).not.toContain(texts.notice)
    expect(good).toMatch(new RegExp(`href="/admin/site-status".*<svg .*${texts.title}`))

    memory.siteAlarms.answer = undefined
    await oldBackup(new Date(0))
    expect(await html(await AdminDashboardPage())).toMatch(NOTICE)
  })

  it('works when the alarms cannot be read', async () => {
    await logInAs('ADMIN')
    facts.mockRejectedValue(new Error('x'))
    const page = await html(await AdminDashboardPage())
    expect(page).toContain(messages.dashboard.welcome)
    expect(page).not.toContain(texts.notice)
    expect(await AlarmNotice()).toBeNull()
  })
})
