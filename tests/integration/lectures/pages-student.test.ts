import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import StudentAttendancePage from '@/app/student/attendance/page'
import StudentClassPage from '@/app/student/classes/[id]/page'
import StudentDashboardPage from '@/app/student/dashboard/page'
import StudentLecturesPage from '@/app/student/lectures/page'
import { hebronNow } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { klass, member, unchanged, user, year } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { lecture, newAction, onDays, record, teach, type TestLecture } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/student/lectures',
}))

const texts = messages.lectures
const today = hebronNow(new Date()).day

let ali: string
let teacher: string
const ids: string[] = []
let other: string

const lectures = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await StudentLecturesPage({ searchParams: Promise.resolve(query) }))
const attendance = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await StudentAttendancePage({ searchParams: Promise.resolve(query) }))

beforeAll(async () => {
  const y = await year(2030)
  teacher = await user('TEACHER', 'Teacher')
  ali = await user('STUDENT', 'Ali')
  other = await user('STUDENT', 'Omar')
  const c = await klass(y, 1, ['فقه@1'])
  const [offeringId] = c.all
  await teach(offeringId, teacher)
  const through = async (studentId: string) => {
    const { id: membershipId, enrollments } = await member(studentId, c, c.all, '2020-01-01')
    return { membershipId, enrollmentId: enrollments[offeringId] }
  }
  const [a, b] = [await through(ali), await through(other)]
  const old = await onDays(offeringId, ...Array.from({ length: 21 }, (_, i) => `2021-01-${String(i + 1).padStart(2, '0')}`))
  const cancelled = await lecture(offeringId, '2021-02-01 10:00-11:00', { status: 'CANCELLED' })
  const running: TestLecture = await lecture(offeringId, `${today} 00:00-23:59`)
  const next = await lecture(offeringId, '2098-01-05 10:00-11:00')
  const nextCancelled = await lecture(offeringId, '2098-01-06 10:00-11:00', { status: 'CANCELLED' })
  const mistake = await lecture(offeringId, '2098-01-07 10:00-11:00', { status: 'MISTAKE' })
  ids.push(...[...old, cancelled, running, next, nextCancelled, mistake].map((row) => row.id))
  await record(running, ali, a, 'PRESENT', teacher)
  await record(running, other, b, 'ABSENT', teacher)
  await record(old[20], ali, a, 'ABSENT', teacher)
  await record(old[10], ali, a, 'LATE', teacher)
  await record(old[0], ali, a, 'PRESENT', teacher)
})

beforeEach(clearCookies)

describe('the pages of the student', () => {
  it.each([
    ['محاضراتي', () => StudentLecturesPage({ searchParams: Promise.resolve({}) })],
    ['سجل الحضور', () => StudentAttendancePage({ searchParams: Promise.resolve({}) })],
  ])('%s is only for students', async (_name, run) => {
    for (const role of ['ADMIN', 'TEACHER'] as const) {
      await logInAs(role)
      expect(await redirectOf(run)).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(run)).toBe('/login')
  })

  it('are linked from the dashboard', async () => {
    await logIn(ali)
    const page = renderToStaticMarkup(await StudentDashboardPage())
    expect(page).toContain('href="/student/lectures"')
    expect(page).toContain('href="/student/attendance"')
  })

  it('show the next lectures with "today" and "cancelled", and the own status at once', async () => {
    await logIn(ali)
    const page = await unchanged(() => lectures())
    expect(page).toContain(texts.page.today)
    expect(page).toContain(texts.state.CANCELLED)
    expect(page).toContain(texts.status.PRESENT)
    expect(page).not.toContain(texts.status.ABSENT) // of the other student
    expect(page.split('<article')).toHaveLength(4) // not the mistake
  })

  it('show both words for a lecture of today that is cancelled (10.1, 10.2)', async () => {
    const c = await klass(await year(2036), 1, ['سيرة@1'])
    const student = await user('STUDENT', 'Nur')
    await member(student, c, c.all, '2020-01-01')
    await lecture(c.all[0], `${today} 00:00-23:59`, { status: 'CANCELLED' })
    await logIn(student)
    expect(await lectures()).toContain(`${texts.page.today} · ${texts.state.CANCELLED}`)
  })

  it('group the ended lectures with totals of the whole subject, also on page 2', async () => {
    await logIn(ali)
    const [first, second] = [await attendance(), await attendance({ page: '2' })]
    for (const page of [first, second]) {
      expect(page).toContain('>فقه</h2>')
      expect(page).toContain(fillText(texts.studentTotals, { present: 1, late: 1, absent: 1 }))
    }
    expect(first).toContain(texts.state.CANCELLED)
    expect(first).toContain(texts.status.NONE)
    expect(first).toContain(`>${texts.status.LATE}</p>`)
    expect(first).toContain('href="/student/attendance?page=2"')
    const foreign = '00000000-0000-4000-8000-000000000000'
    expect(await attendance({ class: foreign })).toContain(texts.noPastLectures)
  })

  it('send no other student, no lecture and no recorder', async () => {
    await logIn(ali)
    const page = (await lectures()) + (await attendance()) + (await attendance({ page: '2' }))
    expect(findSecrets(page)).toEqual([])
    for (const secret of ['Omar', 'Teacher', teacher, other, '0599000000', ...ids]) expect(page).not.toContain(secret)
  })

  it('show the empty texts to a student without lectures', async () => {
    await logInAs('STUDENT')
    expect(await lectures()).toContain(texts.noNextLectures)
    expect(await attendance()).toContain(texts.noPastLectures)
    expect(await db.attendance.count()).toBe(5)
  })
})

describe('the class page of the student', () => {
  const openClass = async (classId: string) =>
    renderToStaticMarkup(await StudentClassPage({ params: Promise.resolve({ id: classId }) }))
  const links = (page: string) => [...page.matchAll(/href="(\/student\/attendance[^"]*)"/g)].map((m) => m[1])

  it('links each subject to its attendance in this class, for a current and a past class', async () => {
    const student = await user('STUDENT', 'Sami')
    const past = await klass(await year(2027), 1, ['حديث@1', 'نحو@2'])
    const current = await klass(await year(2033), 1, ['تفسير@1'])
    const { id: pastMembership } = await member(student, past, past.all, '2020-01-01')
    await db.classMembership.update({
      where: { id: pastMembership },
      data: { endedOn: new Date('2028-06-01T00:00:00Z'), endKind: 'LEFT', endActionId: await newAction(student) },
    })
    await member(student, current, current.all, '2020-01-01')

    await logIn(student)
    for (const c of [past, current]) {
      const page = await unchanged(() => openClass(c.id))
      expect(links(page).sort()).toEqual(
        c.all.map((offeringId) => `/student/attendance?class=${c.id}&amp;offering=${offeringId}`).sort()
      )
    }
    expect(await openClass(past.id)).toContain(messages.academics.status.LEFT)
    await logIn(ali)
    expect(await redirectOf(() => openClass(past.id))).toBe('/403')
  })
})
