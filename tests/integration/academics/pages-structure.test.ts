import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import AcademicYearPage from '@/app/admin/academic-years/[id]/page'
import AcademicYearsPage from '@/app/admin/academic-years/page'
import AdminDashboardPage from '@/app/admin/dashboard/page'
import SubjectsPage from '@/app/admin/subjects/page'
import { getSubjects } from '@/lib/academics'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { klass, member, subject, user, year } from './world'

const texts = messages.academics

/** The value of the date field with this name */
const valueOf = (html: string, name: string) =>
  html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))![0].match(/value="([^"]*)"/)![1]

const openList = async () => renderToStaticMarkup(await AcademicYearsPage())
const openYear = async (id: string) =>
  renderToStaticMarkup(await AcademicYearPage({ params: Promise.resolve({ id }) }))
const openSubjects = async () => renderToStaticMarkup(await SubjectsPage())

/** The page of notFound() */
const isMissing = (run: () => Promise<unknown>) =>
  expect(run()).rejects.toMatchObject({ digest: expect.stringContaining('404') })

beforeEach(clearCookies)
afterAll(() => vi.useRealTimers())

describe.each([
  ['the list of years', () => AcademicYearsPage()],
  ['the page of a year', () => AcademicYearPage({ params: Promise.resolve({ id: 'x' }) })],
  ['the subjects', () => SubjectsPage()],
  ['the dashboard', () => AdminDashboardPage()],
])('%s', (_name, run) => {
  itIsOnlyForAdmins(run)
})

it('the dashboard links to the pages of the academic structure and the lectures (18.1)', async () => {
  await logInAs('ADMIN')
  const html = renderToStaticMarkup(await AdminDashboardPage())
  for (const page of ['academic-years', 'subjects', 'classes', 'waiting', 'accounts', 'lectures', 'lectures/missing']) {
    expect(html).toContain(`href="/admin/${page}"`)
  }
})

describe('the academic years', () => {
  let past: string
  let empty: string

  beforeAll(async () => {
    past = await year(2020)
    const first = await klass(past, 1, ['فقه@1'])
    const second = await klass(past, 2, [])
    for (let i = 0; i < 2; i++) await member(await user('STUDENT'), first, first.all, '2020-09-01')
    await member(await user('STUDENT'), second, [], '2020-09-01')
    await member(await user('STUDENT'), second, [], '2020-09-01', { leftOn: '2020-10-01' })
    await member(await user('STUDENT'), second, [], '2020-09-01', { kind: 'SUBJECT_ONLY' })
  })

  it('fills in the form for a new year, with two dates empty', async () => {
    await logInAs('ADMIN')
    const html = await openList()
    expect(valueOf(html, 'startDate')).toBe('2021-09-01')
    expect(valueOf(html, 'endDate')).toBe('2022-06-30')
    expect(valueOf(html, 'semester1Start')).toBe('2021-09-01')
    expect(valueOf(html, 'semester2End')).toBe('2022-06-30')
    expect(valueOf(html, 'semester1End')).toBe('')
    expect(valueOf(html, 'semester2Start')).toBe('')
    expect(html).toContain(`/admin/academic-years/${past}`)
  })

  it('says how many students have no result after the year has ended', async () => {
    await logInAs('ADMIN')
    const html = await openYear(past)
    expect(valueOf(html, 'semester1End')).toBe('2021-01-15')
    expect(html).toContain(fillText(texts.note.yearEndedWithoutResults, { count: 3 }))
    expect(html).not.toContain(texts.note.noFirstYearClass)
  })

  it('says nothing about results while the year has not ended, and that there is no first-year class', async () => {
    empty = await year(2090)
    await member(await user('STUDENT'), await klass(empty, 2, []), [], '2026-01-01')
    await logInAs('ADMIN')
    const html = await openYear(empty)
    expect(html).toContain(texts.note.noFirstYearClass)
    expect(html).not.toContain(texts.note.yearEndedWithoutResults.split(':')[0].split('.')[0])
  })

  it.each(['not-an-id', '00000000-0000-4000-8000-000000000000'])('shows "not found" for %s', async (id) => {
    await logInAs('ADMIN')
    await isMissing(() => openYear(id))
  })
})

describe('the subjects', () => {
  it('lists them all, and marks the stopped ones', async () => {
    const stopped = await subject('نحو')
    await db.subject.update({ where: { id: stopped }, data: { stoppedAt: new Date() } })
    expect(await getSubjects()).toEqual([
      { id: await subject('فقه'), name: 'فقه', stopped: false },
      { id: stopped, name: 'نحو', stopped: true },
    ])
    await logInAs('ADMIN')
    const html = await openSubjects()
    expect(html).toContain(texts.pages.stopped)
    expect(html).toContain(texts.action.resumeSubject)
    expect(html).toContain(texts.action.stopSubject)
  })

  it('sends a visitor to the login page', async () => {
    expect(await redirectOf(openSubjects)).toBe('/login')
  })
})
