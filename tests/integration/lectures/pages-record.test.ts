import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import StudentEnrollmentAttendancePage from '@/app/admin/students/[id]/attendance/page'
import StudentRecordPage from '@/app/admin/students/[id]/page'
import { fillText, messages } from '@/lib/i18n'
import { klass, member, unchanged, user, year } from '../academics/world'
import { logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { endEnrollment, lecture, markAsMistake, record, type TestLecture } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => '/admin/accounts',
}))

const texts = messages.lectures

let ali: string
let badr: string
let ids: Record<'kept' | 'left' | 'wrong' | 'badr', string>
let cancelled: TestLecture

const open = async (query: Record<string, string>, studentId = ali) =>
  renderToStaticMarkup(
    await StudentEnrollmentAttendancePage({
      params: Promise.resolve({ id: studentId }),
      searchParams: Promise.resolve(query),
    })
  )
const openRecord = async () =>
  renderToStaticMarkup(await StudentRecordPage({ params: Promise.resolve({ id: ali }) }))

beforeAll(async () => {
  const y = await year(2032)
  const teacher = await user('TEACHER', 'Teacher')
  const c = await klass(y, 1, ['فقه@1', 'نحو@1'])
  const wrongClass = await klass(y, 1, ['تفسير@1'])
  ali = await user('STUDENT', 'Ali')
  badr = await user('STUDENT', 'Badr')
  const first = await member(ali, c, c.all, '2020-01-01')
  const second = await member(ali, wrongClass, wrongClass.all, '2020-01-01', { kind: 'SUBJECT_ONLY' })
  const other = await member(badr, c, c.all, '2020-01-01')
  const [kept, left] = c.all
  ids = {
    kept: first.enrollments[kept],
    left: first.enrollments[left],
    wrong: second.enrollments[wrongClass.all[0]],
    badr: other.enrollments[kept],
  }
  for (let day = 1; day <= 20; day++) await lecture(kept, `2021-01-${String(day).padStart(2, '0')} 10:00-11:00`)
  cancelled = await lecture(kept, '2021-02-01 10:00-11:00', { status: 'CANCELLED' })
  await record(cancelled, ali, { membershipId: first.id, enrollmentId: ids.kept }, 'ABSENT', teacher)
  const ofLeft = await lecture(left, '2021-01-05 10:00-11:00')
  await record(ofLeft, ali, { membershipId: first.id, enrollmentId: ids.left }, 'PRESENT', teacher)
  await endEnrollment(ids.left, 'LEFT', '2021-01-06')
  const ofWrong = await lecture(wrongClass.all[0], '2021-01-07 10:00-11:00')
  await record(ofWrong, ali, { membershipId: second.id, enrollmentId: ids.wrong }, 'ABSENT', teacher)
  await markAsMistake(second.id)
})

beforeEach(clearCookies)

describe('the attendance in the academic record', () => {
  it('has the numbers of every enrollment, also an ended one and a mistake', async () => {
    await logInAs('ADMIN')
    const page = await unchanged(openRecord)
    expect(page).toContain(fillText(texts.totals, { present: 0, late: 0, absent: 0, notRecorded: 20 }))
    expect(page).toContain(fillText(texts.totals, { present: 1, late: 0, absent: 0, notRecorded: 0 }))
    expect(page).toContain(
      `${texts.new.withMistake} · ${fillText(texts.totals, { present: 0, late: 0, absent: 1, notRecorded: 0 })}`
    )
    for (const id of [ids.kept, ids.left, ids.wrong]) expect(page).toContain(`/attendance?enrollment=${id}`)
    expect(findSecrets(page)).toEqual([])
  })

  it('lists one enrollment in pages of 20, and nothing of another student', async () => {
    await logInAs('ADMIN')
    const page = await open({ enrollment: ids.kept })
    expect(page).toContain('فقه')
    expect(page).toContain(texts.state.CANCELLED)
    expect(page.match(/<li class="flex items-center/g)).toHaveLength(20)
    expect(page).toContain(`enrollment=${ids.kept}&amp;page=2`)
    expect((await open({ enrollment: ids.kept, page: '2' })).match(/<li class="flex items-center/g)).toHaveLength(1)
    expect(await open({ enrollment: ids.wrong })).toContain(texts.new.withMistake)
    for (const enrollment of [ids.badr, 'x', '00000000-0000-4000-8000-000000000000']) {
      const foreign = await open({ enrollment })
      expect(foreign).toContain(texts.noLectures)
      expect(foreign).not.toContain('فقه')
    }
    for (const studentId of ['x', '00000000-0000-4000-8000-000000000000']) {
      await expect(open({ enrollment: ids.kept }, studentId)).rejects.toThrow()
    }
    for (const role of ['TEACHER', 'STUDENT'] as const) {
      await logInAs(role)
      expect(await redirectOf(() => open({ enrollment: ids.kept }))).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(() => open({ enrollment: ids.kept }))).toBe('/login')
  })
})
