import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminOfferingPage from '@/app/admin/offerings/[id]/page'
import TeacherStudentAttendancePage from '@/app/teacher/offerings/[id]/students/[studentId]/attendance/page'
import TeacherOfferingPage from '@/app/teacher/offerings/[id]/page'
import { fillText, messages } from '@/lib/i18n'
import { klass, member, unchanged, user, year } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { lecture, record, teach, type TestLecture } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => '/teacher/offerings',
}))

const texts = messages.lectures
const UNKNOWN = '00000000-0000-4000-8000-000000000000'

let teacher: string
let stranger: string
let offeringId: string
let otherOffering: string
let ali: string
let badr: string
let past: TestLecture[]
let cancelled: TestLecture
let mistake: TestLecture
let elsewhere: TestLecture

const open = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(
    await TeacherOfferingPage({ params: Promise.resolve({ id: offeringId }), searchParams: Promise.resolve(query) })
  )
const openStudent = (id: string, studentId: string) =>
  TeacherStudentAttendancePage({ params: Promise.resolve({ id, studentId }), searchParams: Promise.resolve({}) })

beforeAll(async () => {
  const y = await year(2031)
  teacher = await user('TEACHER', 'Teacher')
  stranger = await user('TEACHER', 'Stranger')
  const c = await klass(y, 1, ['فقه@1', 'نحو@1'])
  ;[offeringId, otherOffering] = c.all
  await teach(offeringId, teacher)
  await teach(otherOffering, stranger)
  ali = await user('STUDENT', 'Ali')
  badr = await user('STUDENT', 'Badr')
  const { id: membershipId, enrollments } = await member(ali, c, c.all, '2020-01-01')
  await member(badr, c, [otherOffering], '2020-01-01')
  const days = Array.from({ length: 19 }, (_, i) => `2021-01-${String(i + 1).padStart(2, '0')}`)
  past = []
  for (const day of days) past.push(await lecture(offeringId, `${day} 10:00-11:00`))
  cancelled = await lecture(offeringId, '2021-02-01 10:00-11:00', { status: 'CANCELLED' })
  mistake = await lecture(offeringId, '2021-02-02 10:00-11:00', { status: 'MISTAKE' })
  elsewhere = await lecture(otherOffering, '2021-03-01 10:00-11:00')
  const through = { membershipId, enrollmentId: enrollments[offeringId] }
  await record(past[0], ali, through, 'PRESENT', teacher)
  await record(past[1], ali, through, 'ABSENT', teacher)
  await record(elsewhere, ali, { membershipId, enrollmentId: enrollments[otherOffering] }, 'ABSENT', stranger)
})

beforeEach(clearCookies)

describe('the offering page of the teacher', () => {
  it('shows the lectures in pages of 20 and three numbers beside each student', async () => {
    await logIn(teacher)
    const page = await unchanged(() => open())
    expect(page).toContain(fillText(texts.totals, { present: 1, late: 0, absent: 1, notRecorded: 17 }))
    expect(page).toContain(`/teacher/offerings/${offeringId}/students/${ali}/attendance`)
    expect(page).toContain(`/teacher/lectures/${past[0].id}`)
    expect(page).toContain(`/teacher/lectures/${cancelled.id}`)
    // 19 past, one cancelled, and the mistake that nobody but admin sees
    expect(page).not.toContain(mistake.id)
    expect(page).not.toContain(elsewhere.id)
    expect(page).not.toContain('Badr')
    expect(findSecrets(page)).toEqual([])
    await lecture(offeringId, '2021-02-03 10:00-11:00')
    expect(await open()).toContain('lectures=2')
    expect(await open({ lectures: '2' })).toContain(`/teacher/lectures/${past[0].id}`)
    expect(await open({ lectures: '2' })).not.toContain(`/teacher/lectures/${past[1].id}`)
  })

  it('shows one student only in this offering, and the same answer for every other ID', async () => {
    await logIn(teacher)
    const page = renderToStaticMarkup(await openStudent(offeringId, ali))
    expect(page).toContain('Ali')
    expect(page).toContain(texts.status.PRESENT)
    expect(page).not.toContain('مارس')
    expect(page).not.toContain('Stranger')
    expect(findSecrets(page)).toEqual([])
    for (const [o, s] of [[offeringId, badr], [otherOffering, ali], [offeringId, teacher], [offeringId, UNKNOWN], ['x', ali]]) {
      expect(await redirectOf(() => openStudent(o, s))).toBe('/403')
    }
    for (const role of ['ADMIN', 'STUDENT'] as const) {
      await logInAs(role)
      expect(await redirectOf(() => openStudent(offeringId, ali))).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(() => openStudent(offeringId, ali))).toBe('/login')
  })
})

describe('the offering page of admin', () => {
  it('shows all lectures, also a mistake, the links to add and the numbers', async () => {
    await logInAs('ADMIN')
    const page = renderToStaticMarkup(
      await AdminOfferingPage({ params: Promise.resolve({ id: offeringId }), searchParams: Promise.resolve({}) })
    )
    expect(page).toContain(`/admin/offerings/${offeringId}/lectures/add`)
    expect(page).toContain(`/admin/offerings/${offeringId}/lectures/weekly`)
    expect(page).toContain(`/admin/lectures/${mistake.id}`)
    expect(page).toContain(fillText(texts.totals, { present: 1, late: 0, absent: 1, notRecorded: 18 }))
    expect(page).toContain('lectures=2')
  })
})
