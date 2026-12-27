import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import EditLecturePage from '@/app/admin/lectures/[id]/edit/page'
import AdminLecturePage from '@/app/admin/lectures/[id]/page'
import MissingLecturesPage from '@/app/admin/lectures/missing/page'
import AdminLecturesPage from '@/app/admin/lectures/page'
import AddLecturePage from '@/app/admin/offerings/[id]/lectures/add/page'
import { MissingCount } from '@/components/lectures/MissingCount'
import { hebronNow } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { getAdminLectures, getMissingLectures } from '@/lib/lectures'
import { klass, member, unchanged, user, year } from '../academics/world'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { redirectOf } from '../setup/next-mocks'
import { findSecrets } from '../setup/no-secrets'
import { lecture, markAsMistake, record, teach, type TestLecture } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  usePathname: () => '/admin/lectures',
}))

const texts = messages.lectures
const NOBODY = '00000000-0000-4000-8000-000000000000'
const params = (id: string) => ({ params: Promise.resolve({ id }) })
const open = async (id: string) => renderToStaticMarkup(await AdminLecturePage(params(id)))

let teacher: string
let offeringId: string
let l: Record<'past' | 'future' | 'cancelled' | 'mistake', TestLecture>

beforeAll(async () => {
  const y = await year(2030)
  teacher = await user('TEACHER', 'Teacher')
  const c = await klass(y, 1, ['فقه@1'])
  offeringId = c.all[0]
  await teach(offeringId, teacher)
  const through = async (name: string, options: Parameters<typeof member>[4] = {}) => {
    const studentId = await user('STUDENT', name)
    const { id: membershipId, enrollments } = await member(studentId, c, c.all, '2020-01-01', options)
    return { studentId, membershipId, enrollmentId: enrollments[offeringId] }
  }
  const ali = await through('Ali')
  const hidden = await through('Hidden')
  await through('Gone', { leftOn: '2020-02-01' })
  l = {
    past: await lecture(offeringId, '2021-01-03 10:00-11:00'),
    future: await lecture(offeringId, '2098-01-05 10:00-11:00'),
    cancelled: await lecture(offeringId, '2021-01-10 10:00-11:00', { status: 'CANCELLED' }),
    mistake: await lecture(offeringId, '2021-01-17 10:00-11:00', { status: 'MISTAKE' }),
  }
  for (const row of [l.past, l.cancelled]) await record(row, ali.studentId, ali, 'ABSENT', teacher)
  await record(l.past, ali.studentId, ali, 'PRESENT', teacher)
  await record(l.past, hidden.studentId, hidden, 'PRESENT', teacher)
  await markAsMistake(hidden.membershipId)
})

beforeEach(clearCookies)

describe('the lecture page of admin', () => {
  itIsOnlyForAdmins(() => AdminLecturePage(params(NOBODY)))

  it('is "not found" for a wrong ID', async () => {
    await logInAs('ADMIN')
    for (const id of [NOBODY, 'x']) await expect(AdminLecturePage(params(id))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
  })

  it('has the form, the second list, the history and the hidden attendance, and changes nothing', async () => {
    await logInAs('ADMIN')
    const page = await unchanged(() => open(l.past.id))
    expect(page).toContain(texts.action.save)
    expect(page.indexOf('Ali')).toBeLessThan(page.indexOf(texts.others))
    expect(page.indexOf('Gone')).toBeGreaterThan(page.indexOf(texts.others))
    expect(page).toContain(`>${messages.academics.action.mistake}</h2>`)
    expect(page).toContain('Hidden')
    // Ali: the later value first
    const history = page.slice(page.indexOf(texts.new.history))
    expect(history.indexOf(texts.status.PRESENT)).toBeLessThan(history.indexOf(texts.status.ABSENT))
    expect(history).toContain('Teacher')
    expect(page).toContain(texts.action.cancel)
    expect(page).toContain(`/admin/lectures/${l.past.id}/edit`)
    expect(findSecrets(page)).toEqual([])
    expect(page).not.toContain('0599000000')
  })

  it('shows a lecture without buttons to record when it has not started, is cancelled or a mistake', async () => {
    await logInAs('ADMIN')
    const future = await open(l.future.id)
    expect(future).toContain(texts.notStarted)
    expect(future).not.toContain('aria-pressed')
    for (const row of [l.cancelled, l.mistake]) {
      const page = await open(row.id)
      expect(page).not.toContain('aria-pressed')
      expect(page).not.toContain(texts.action.save)
      expect(page).toContain(`>${messages.academics.action.undo}</button>`)
      expect(page).not.toContain(`/admin/lectures/${row.id}/edit`)
    }
    expect(await open(l.cancelled.id)).toContain('Ali')
  })
})


describe('the pages to add and to change a lecture', () => {
  itIsOnlyForAdmins(() => AddLecturePage(params(NOBODY)))
  itIsOnlyForAdmins(() => EditLecturePage(params(NOBODY)))

  it('ask only for date and times, and a cancelled lecture has no edit page', async () => {
    await logInAs('ADMIN')
    const add = renderToStaticMarkup(await AddLecturePage(params(offeringId)))
    expect(add.match(/<input/g)).toHaveLength(3)
    expect(add).toContain('فقه')
    const edit = renderToStaticMarkup(await EditLecturePage(params(l.past.id)))
    expect(edit).toContain('value="2021-01-03"')
    for (const row of [l.cancelled, l.mistake]) {
      expect(await redirectOf(() => EditLecturePage(params(row.id)))).toBe(`/admin/lectures/${row.id}`)
    }
    for (const id of [NOBODY, 'x']) {
      for (const page of [AddLecturePage, EditLecturePage]) {
        await expect(page(params(id))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
      }
    }
  })
})

describe('the list of lectures and the missing attendance', () => {
  const search = { searchParams: Promise.resolve({}) }
  const list = async (query: Record<string, string> = {}) =>
    renderToStaticMarkup(await AdminLecturesPage({ searchParams: Promise.resolve(query) }))
  const everyPeriod = { from: '', to: '' }
  const cards = (page: string) => page.split('<article').length - 1

  itIsOnlyForAdmins(() => AdminLecturesPage(search))
  itIsOnlyForAdmins(() => MissingLecturesPage(search))

  it('shows today by default, and every period with both dates empty', async () => {
    const today = hebronNow(new Date()).day
    await logInAs('ADMIN')
    expect((await getAdminLectures({})).filter).toMatchObject({ from: today, to: today })
    expect(await list()).toContain(texts.noLectures)
    const all = await unchanged(() => list(everyPeriod))
    expect(cards(all)).toBe(4)
    for (const text of ['فقه', 'Teacher', texts.state.MISTAKE, texts.state.CANCELLED, texts.state.NOT_STARTED]) {
      expect(all).toContain(text)
    }
    expect(all).toContain(texts.outside)
  })

  it('filters by state and subject, and ignores wrong values', async () => {
    await logInAs('ADMIN')
    expect(cards(await list({ ...everyPeriod, state: 'CANCELLED' }))).toBe(1)
    expect(cards(await list({ ...everyPeriod, class: 'x', subject: 'x', teacher: "' OR 1", state: 'x', page: '-1' }))).toBe(4)
    expect((await getAdminLectures({ from: '0000-01-01', to: 'x' })).filter).toMatchObject({ from: '', to: '' })
    expect(cards(await list({ ...everyPeriod, teacher: NOBODY }))).toBe(0)
  })

  it('shows the missing attendance with the same number as the dashboard, and 20 per page', async () => {
    await logInAs('ADMIN')
    const count = async () => (await MissingCount()) as string
    // Gone left before the day, and Ali has a status: nothing is missing yet
    expect(await count()).toBe(fillText(texts.new.missingCount, { count: 0 }))
    const today = hebronNow(new Date()).day
    for (let day = 1; day <= 21; day++) {
      await lecture(offeringId, `2022-01-${String(day).padStart(2, '0')} 10:00-11:00`)
    }
    expect(await count()).toBe(fillText(texts.new.missingCount, { count: 21 }))
    const first = await getMissingLectures({})
    expect([first.items.length, first.pages, first.items[0].day]).toEqual([20, 2, '2022-01-21'])
    expect((await getMissingLectures({ page: '2' })).items).toHaveLength(1)
    const page = renderToStaticMarkup(await MissingLecturesPage(search))
    expect(page).not.toContain(texts.teacherUntilMidnight)
    expect(page).toContain('href="/admin/lectures/missing?page=2"')

    // One of today that has ended: the teacher can still record it
    if (hebronNow(new Date()).time > '00:01') {
      await lecture(offeringId, `${today} 00:00-00:01`)
      expect(renderToStaticMarkup(await MissingLecturesPage(search))).toContain(texts.teacherUntilMidnight)
    }
    expect(await db.attendanceValue.count()).toBe(4)
  })
})
