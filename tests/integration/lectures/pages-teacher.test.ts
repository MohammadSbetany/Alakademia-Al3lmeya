import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import TeacherDashboardPage from '@/app/teacher/dashboard/page'
import TeacherLecturePage from '@/app/teacher/lectures/[id]/page'
import TeacherLecturesPage from '@/app/teacher/lectures/page'
import { hebronNow } from '@/lib/academics/calendar'
import { formatSlot, messages } from '@/lib/i18n'
import { klass, member, unchanged, user, year } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { lecture, record, teach, type TestLecture } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => '/teacher/lectures',
}))

const texts = messages.lectures
const today = hebronNow(new Date()).day

let teacher: string
let stranger: string
let offeringId: string
let l: Record<'past' | 'future' | 'today' | 'cancelled' | 'mistake', TestLecture>
let theirs: TestLecture

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const open = async (id: string) => renderToStaticMarkup(await TeacherLecturePage(params(id)))

beforeAll(async () => {
  const y = await year(2030)
  teacher = await user('TEACHER', 'Teacher')
  stranger = await user('TEACHER', 'Stranger')
  const c = await klass(y, 1, ['فقه@1'])
  const other = await klass(y, 1, ['نحو@1'])
  offeringId = c.all[0]
  await teach(offeringId, teacher)
  await teach(other.all[0], stranger)
  const ali = await user('STUDENT', 'Ali')
  const { id: membershipId, enrollments } = await member(ali, c, c.all, '2020-01-01')
  const through = { membershipId, enrollmentId: enrollments[offeringId] }
  l = {
    past: await lecture(offeringId, '2021-01-03 10:00-11:00'),
    future: await lecture(offeringId, '2098-01-05 10:00-11:00'),
    today: await lecture(offeringId, `${today} 00:00-23:59`),
    cancelled: await lecture(offeringId, '2021-01-10 10:00-11:00', { status: 'CANCELLED' }),
    mistake: await lecture(offeringId, '2021-01-17 10:00-11:00', { status: 'MISTAKE' }),
  }
  theirs = await lecture(other.all[0], `${today} 00:00-23:59`)
  await record(l.cancelled, ali, through, 'ABSENT', teacher)
})

beforeEach(clearCookies)

describe('the lecture page of the teacher', () => {
  it('is only for the teacher of the offering', async () => {
    for (const role of ['ADMIN', 'STUDENT'] as const) {
      await logInAs(role)
      expect(await redirectOf(() => TeacherLecturePage(params(l.today.id)))).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(() => TeacherLecturePage(params(l.today.id)))).toBe('/login')
    await logIn(teacher)
    // Another offering, a mistake, a missing and a broken ID all look the same
    for (const id of [theirs.id, l.mistake.id, '00000000-0000-4000-8000-000000000000', 'x']) {
      expect(await redirectOf(() => TeacherLecturePage(params(id)))).toBe('/403')
    }
  })

  it('records today, and nothing changes by opening it', async () => {
    await logIn(teacher)
    const page = await unchanged(() => open(l.today.id))
    expect(page).toContain(texts.action.save)
    expect(page).toContain(texts.action.restPresent)
    expect(page).toContain('Ali')
    expect(findSecrets(page)).toEqual([])
    for (const secret of ['0599000000', 'Stranger', stranger]) expect(page).not.toContain(secret)
  })

  it('only shows the list before the start and after the day, and no list of a cancelled lecture', async () => {
    await logIn(teacher)
    for (const [which, text] of [['future', texts.notStarted], ['past', texts.dayEnded]] as const) {
      const page = await open(l[which].id)
      expect(page).toContain(text)
      expect(page).toContain('Ali')
      expect(page).not.toContain(texts.action.save)
      expect(page).not.toContain('aria-pressed')
    }
    const cancelled = await open(l.cancelled.id)
    expect(cancelled).toContain(texts.state.CANCELLED)
    expect(cancelled).not.toContain('Ali')
  })
})

describe('the lectures of the teacher', () => {
  const list = async (query: Record<string, string> = {}) =>
    renderToStaticMarkup(await TeacherLecturesPage({ searchParams: Promise.resolve(query) }))
  const run = () => TeacherLecturesPage({ searchParams: Promise.resolve({}) })

  it('is only for teachers, and the dashboard links to it', async () => {
    for (const role of ['ADMIN', 'STUDENT'] as const) {
      await logInAs(role)
      expect(await redirectOf(run)).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(run)).toBe('/login')
    await logIn(teacher)
    expect(renderToStaticMarkup(await TeacherDashboardPage())).toContain('href="/teacher/lectures"')
  })

  it('shows today, the next and the past lectures, and only the own ones', async () => {
    await logIn(teacher)
    const page = await unchanged(() => list({ today: '9', next: 'x', past: '1' }))
    const order = [texts.page.today, texts.page.next, texts.page.past].map((title) => page.indexOf(`>${title}</h2>`))
    expect(order.every((at, i) => at > (order[i - 1] ?? -1))).toBe(true)
    // Today: the button and the reminder, because Ali has no status
    expect(page).toContain(`aria-label="${texts.action.record}: فقه${messages.ui.listSeparator}${formatSlot({ start: '00:00', end: '23:59' })}"`)
    expect(page).toContain(texts.recordToday)
    expect(page.split(`>${texts.action.record}</a>`)).toHaveLength(2)
    expect(page).toContain(texts.state.CANCELLED)
    expect(page).toContain(`/teacher/lectures/${l.past.id}`)
    for (const id of [l.mistake.id, theirs.id]) expect(page).not.toContain(id)
    for (const secret of ['Ali', 'Stranger', 'نحو', '0599000000']) expect(page).not.toContain(secret)
  })

  it('tells a teacher without an assignment, and shows the empty text', async () => {
    await logInAs('TEACHER')
    const page = await list()
    expect(page).toContain(messages.academics.note.noAssignments)
    expect(page).not.toContain(texts.page.past)

    const newTeacher = await user('TEACHER', 'New')
    const y = await year(2031)
    await teach((await klass(y, 1, ['فقه@1'])).all[0], newTeacher)
    clearCookies()
    await logIn(newTeacher)
    expect((await list()).split(texts.noLectures)).toHaveLength(2)
  })
})
