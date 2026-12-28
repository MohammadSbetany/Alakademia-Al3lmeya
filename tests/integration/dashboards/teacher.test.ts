import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import TeacherDashboardPage from '@/app/teacher/dashboard/page'
import { ACTIVITIES } from '@/lib/grades'
import { hebronNow } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { teacherWork } from '@/lib/db/queries/exam-pages'
import { activitiesPage } from '@/lib/db/queries/grade-pages'
import { fillText, messages } from '@/lib/i18n'
import { getTeacherLectures, getTeacherToday } from '@/lib/lectures'
import { klass, member, unchanged, user, year } from '../academics/world'
import { newExam, school } from '../exams/world'
import { enter, gradeSchool, gradeStudent, NOW, release } from '../grades/world'
import { lecture, record, teach, type TestLecture } from '../lectures/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/teacher/dashboard',
  useRouter: () => ({ refresh: () => {} }),
}))

const texts = messages.dashboard
const page = async () => renderToStaticMarkup(await TeacherDashboardPage())
beforeEach(clearCookies)

describe('the lectures on the main page of a teacher', () => {
  const DAY = '2095-03-07'
  let teacher: string
  let stranger: string
  let ali: string
  let through: { membershipId: string; enrollmentId: string }
  let l: Record<'late' | 'early' | 'next' | 'cancelledNext', TestLecture>
  let offering: string
  const at = async (day: string, time: string, id = teacher) => {
    const { today, next } = await getTeacherToday(id, { day, time })
    return { today: today.map((row) => [row.id, row.state]), next: next && next.id }
  }

  beforeAll(async () => {
    const y = await year(2094)
    ;[teacher, stranger, ali] = [await user('TEACHER', 'Teacher'), await user('TEACHER', 'Stranger'), await user('STUDENT', 'Ali')]
    const c = await klass(y, 1, ['فقه@1', 'نحو@1', 'سيرة@1'])
    offering = c.o['فقه@1']
    await teach(offering, teacher)
    await teach(c.o['نحو@1'], stranger)
    const old = await teach(c.o['سيرة@1'], teacher)
    await db.teacherAssignment.update({ where: { id: old.id }, data: { endedOn: new Date('2094-10-01'), endedById: teacher } })
    const { id: membershipId, enrollments } = await member(ali, c, c.all, '2094-09-01')
    through = { membershipId, enrollmentId: enrollments[offering] }
    l = {
      late: await lecture(offering, `${DAY} 14:00-15:00`),
      early: await lecture(offering, `${DAY} 10:00-11:00`),
      cancelledNext: await lecture(offering, '2095-03-08 10:00-11:00', { status: 'CANCELLED' }),
      next: await lecture(offering, '2095-03-09 10:00-11:00'),
    }
    await lecture(offering, `${DAY} 12:00-13:00`, { status: 'MISTAKE' })
    await lecture(offering, '2095-03-06 10:00-11:00')
    for (const other of ['نحو@1', 'سيرة@1']) await lecture(c.o[other], `${DAY} 08:00-09:00`)
  })

  it('are those of today in the order of time, and change their state at the first minute', async () => {
    expect(await at(DAY, '09:59')).toEqual({ today: [[l.early.id, 'NOT_STARTED'], [l.late.id, 'NOT_STARTED']], next: null })
    expect(await at(DAY, '10:00')).toEqual({ today: [[l.early.id, 'NOT_RECORDED'], [l.late.id, 'NOT_STARTED']], next: null })
    await record(l.early, ali, through, 'PRESENT', teacher)
    // Also after the last lecture has ended: the teacher can record until midnight
    expect(await at(DAY, '23:59')).toEqual({ today: [[l.early.id, 'RECORDED'], [l.late.id, 'NOT_RECORDED']], next: null })
  })

  it('are the same as on the list of lectures', async () => {
    const now = { day: DAY, time: '14:30' }
    expect((await getTeacherToday(teacher, now)).today).toEqual((await getTeacherLectures(teacher, {}, now)).today.items)
  })

  it('are the next one that takes place on a day without a lecture, or with cancelled ones only', async () => {
    expect(await at('2095-03-01', '00:00')).toMatchObject({ today: [], next: expect.any(String) })
    expect(await at('2095-03-08', '00:00')).toEqual({ today: [[l.cancelledNext.id, 'CANCELLED']], next: l.next.id })
    expect(await at('2095-03-10', '00:00')).toEqual({ today: [], next: null })
  })

  it('belong to an open assignment only', async () => {
    const own = await at(DAY, '12:00')
    const theirs = await at(DAY, '12:00', stranger)
    expect(own.today).toHaveLength(2)
    expect(theirs.today).toHaveLength(1)
    expect(own.today.flat()).not.toContain(theirs.today[0][0])
    expect(await at(DAY, '12:00', ali)).toEqual({ today: [], next: null })
  })
})

describe('the work on the main page of a teacher', () => {
  const at = (day: string) => new Date(`${day}T09:00:00Z`)

  it('has the drafts with a date from 7 days before their start, until they are published', async () => {
    const s = await school(1)
    const other = await school(1)
    const exams = async (now: Date, id = s.teacher) =>
      (await teacherWork(db, id, now)).flatMap((work) => (work.kind === 'EXAM' ? [work.examId] : []))
    expect(await exams(at('2026-10-01'))).toEqual([]) // Both drafts have no date, which only admin gives them
    const start = at('2026-11-10')
    await db.exam.update({ where: { id: s.midterm }, data: { startsAt: start, endsAt: at('2026-11-11') } })
    await newExam(s.offeringId, { startsAt: start }) // A demo exam
    expect(await exams(new Date(at('2026-11-03').getTime() - 1))).toEqual([])
    expect(await exams(at('2026-11-03'))).toEqual([s.midterm])
    expect(await exams(at('2026-11-12'))).toEqual([s.midterm])
    for (const id of [other.teacher, s.admin, s.students[0]]) expect(await exams(at('2026-11-03'), id)).toEqual([])
    await db.exam.update({ where: { id: s.midterm }, data: { durationMinutes: 60, publishedAt: at('2026-11-02') } })
    expect(await exams(at('2026-11-03'))).toEqual([])
  })

  it('has the offerings where activities grades are missing, only after the final exam', async () => {
    const KEY = 'a@2' // Its final exam ends ten days before NOW
    const s = await gradeSchool(3, [KEY])
    const offeringId = s.c.o[KEY]
    const missing = async (now = NOW, id = s.teacher) =>
      (await teacherWork(db, id, now)).map((work) => [work.kind, work.offeringId, work.kind === 'ACTIVITIES' && work.students])
    expect(await missing(new Date('2027-06-10T11:59:00Z'))).toEqual([])
    expect(await missing()).toEqual([['ACTIVITIES', offeringId, 3]])
    for (const id of [(await gradeSchool(1, [KEY])).teacher, s.admin, s.students[0].id]) {
      expect((await missing(NOW, id)).flat()).not.toContain(offeringId)
    }

    const [first, second, third] = s.students
    await enter(s, first.e[KEY], ACTIVITIES, '0')
    await enter(s, second.e[KEY], ACTIVITIES, '15')
    await enter(s, second.e[KEY], ACTIVITIES, null) // Taken away again
    await release(s, third.e[KEY])
    expect(await missing()).toEqual([['ACTIVITIES', offeringId, 1]])
    // The page behind the link says the same
    const { rows } = (await activitiesPage(db, { id: s.teacher, role: 'TEACHER' }, offeringId, NOW))!
    expect(rows.filter((row) => row.value === '' && !row.released).map((row) => row.id)).toEqual([second.e[KEY]])
    await enter(s, second.e[KEY], ACTIVITIES, '15')
    expect(await missing()).toEqual([])

    // A final exam on paper has no dates: after the semester
    await db.exam.update({ where: { id: s.exams[KEY].final }, data: { publishedAt: null, startsAt: null, endsAt: null } })
    await gradeStudent(s)
    expect(await missing(new Date('2027-06-30T20:59:00Z'))).toEqual([])
    expect(await missing(new Date('2027-06-30T21:00:00Z'))).toEqual([['ACTIVITIES', offeringId, 1]])
    await db.offering.update({ where: { id: offeringId }, data: { activitiesPercentage: 0 } })
    expect(await missing(new Date('2027-07-05T09:00:00Z'))).toEqual([])
  })
})

describe('the main page of a teacher', () => {
  it('shows today, then what waits, then the sections, and nothing of others', async () => {
    const s = await school(1)
    const other = await school(1)
    const today = hebronNow(new Date()).day
    const own = await lecture(s.offeringId, `${today} 00:00-23:59`)
    const theirs = await lecture(other.offeringId, `${today} 00:00-23:59`)
    for (const { midterm } of [s, other]) await db.exam.update({ where: { id: midterm }, data: { startsAt: new Date(Date.now() + 86_400_000) } })
    await logIn(s.teacher)
    const html = await unchanged(page)

    expect([...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map(([, title]) => title)).toEqual([texts.today, texts.waiting, texts.all])
    expect(html).toContain(messages.lectures.state.NOT_RECORDED)
    expect(html).toContain(`href="/teacher/lectures/${own.id}"`)
    expect(html).toContain(messages.lectures.action.record)
    expect(html).toContain(`href="/teacher/exams/${s.midterm}"`)
    const student = await db.user.findUniqueOrThrow({ where: { id: s.students[0] } })
    for (const foreign of [theirs.id, other.midterm, student.fullName]) expect(html).not.toContain(foreign)
    expect(findSecrets(html)).toEqual([])
  })

  it('says how many activities grades are missing, with a link to their form', async () => {
    const y = await year(2019)
    const c = await klass(y, 1, ['قديم@1'])
    const teacher = await user('TEACHER')
    await teach(c.all[0], teacher)
    await member(await user('STUDENT'), c, c.all, '2019-09-01')
    await newExam(c.all[0], { type: 'FINAL', percentage: 40 })
    await logIn(teacher)
    const html = await page()
    expect(html).toContain(`href="/teacher/offerings/${c.all[0]}/activities"`)
    expect(html).toContain(fillText(texts.withoutActivities, { count: 1 }))
  })

  it('has only the sections without lectures and work, and is only for teachers', async () => {
    await logInAs('TEACHER')
    const html = await page()
    expect([...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map(([, title]) => title)).toEqual([texts.all])
    for (const role of ['ADMIN', 'STUDENT'] as const) {
      clearCookies()
      await logInAs(role)
      expect(await redirectOf(TeacherDashboardPage)).toBe('/403')
    }
  })
})
