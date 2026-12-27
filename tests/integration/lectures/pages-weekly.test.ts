import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import WeeklyLecturesPage from '@/app/admin/offerings/[id]/lectures/weekly/page'
import { formatDay, formatWeekday, messages } from '@/lib/i18n'
import { getWeeklyPage } from '@/lib/lectures'
import { klass, unchanged, year } from '../academics/world'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { lecture } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ push: () => {} }),
  usePathname: () => '/admin/offerings',
}))

const texts = messages.lectures
const NOBODY = '00000000-0000-4000-8000-000000000000'
const now = { day: '2030-08-01', time: '12:00' }
let offeringId: string

const props = (id: string, query: Record<string, string | string[]> = {}) =>
  ({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })
const open = async (query: Record<string, string | string[]> = {}) =>
  renderToStaticMarkup(await WeeklyLecturesPage(props(offeringId, query)))
// October 2030: the 6th is a Sunday
const october = { from: '2030-10-06', to: '2030-10-15' }

beforeAll(async () => {
  offeringId = (await klass(await year(2030), 1, ['فقه@1'])).all[0]
  await lecture(offeringId, '2030-10-13 10:00-11:00')
})

beforeEach(clearCookies)

describe('the page of weekly lectures', () => {
  itIsOnlyForAdmins(() => WeeklyLecturesPage(props(NOBODY)))

  it('is "not found" for a wrong ID', async () => {
    await logInAs('ADMIN')
    for (const id of [NOBODY, 'x']) {
      await expect(WeeklyLecturesPage(props(id))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
    }
  })

  it('fills in the semester, or the rest of it while it runs', async () => {
    const filled = async (day: string) => {
      const { from, to, preview } = (await getWeeklyPage(offeringId, {}, { day, time: '12:00' }))!
      return [from, to, preview]
    }
    expect(await filled('2030-08-01')).toEqual(['2030-09-01', '2031-01-15', null])
    expect(await filled('2030-11-01')).toEqual(['2030-11-01', '2031-01-15', null])
    expect(await filled('2031-03-01')).toEqual(['2030-09-01', '2031-01-15', null])
  })

  it('shows the lectures of several weekly times and saves nothing', async () => {
    await logInAs('ADMIN')
    const page = await unchanged(() => open({ ...october, t: ['0-1000-1100', '2-1630-1800'] }))
    expect(page.match(/type="checkbox"/g)).toHaveLength(3) // Sunday the 6th, Tuesday the 8th and 15th
    for (const day of ['2030-10-06', '2030-10-08', '2030-10-15']) {
      expect(page).toContain(formatDay(day))
      expect(page).toContain(formatWeekday(day))
    }
    expect(page).toContain(texts.exists)
    // A period before the semester
    const early = await getWeeklyPage(offeringId, { from: '2030-08-04', to: '2030-08-04', t: '0-1000-1100' }, now)
    expect(early!.preview).toMatchObject({ create: [{ codes: ['W19'] }] })
  })

  it('shows only the text for too many, nothing new and wrong values', async () => {
    await logInAs('ADMIN')
    const every = ['0', '1', '2', '3', '4', '5', '6'].map((day) => `${day}-1000-1100`)
    for (const [query, text] of [
      [{ from: '2030-09-01', to: '2031-09-01', t: every }, texts.tooMany],
      [{ from: '2030-10-13', to: '2030-10-13', t: '0-1000-1100' }, texts.nothingNew],
      [{ ...october, t: '0--1100' }, texts.timesRequired],
      [{ ...october, t: '0-9900-1100' }, texts.timesRequired],
      [{ ...october, t: '0-1100-1000' }, texts.endBeforeStart],
      [{ from: '2030-10-15', to: '2030-10-06', t: '0-1000-1100' }, messages.academics.endBeforeStart],
      [{ from: '0000-01-01', to: 'x', t: '0-1000-1100' }, texts.timesRequired],
    ] as const) {
      const page = await open(query as Record<string, string | string[]>)
      expect(page).toContain(text)
      expect(page).not.toContain('type="checkbox"')
    }
    // A real date that saving would refuse
    for (const period of [{ from: '1999-12-26', to: '2000-01-05' }, { from: '2100-12-26', to: '2101-01-05' }, { from: '1850-01-01', to: '1850-01-08' }]) {
      const page = await open({ ...period, t: '0-1000-1100' })
      expect(page).toContain(messages.ui.dateInvalid)
      expect(page).not.toContain('type="checkbox"')
    }
    const ignored = await open({ t: ['x', '9-1000-1100', "0'--"] })
    expect(ignored).not.toContain('type="checkbox"')
  })
})
