import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import StudentDashboardPage from '@/app/student/dashboard/page'
import { hebronNow } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { currentExams, ownExamPage, runningExams } from '@/lib/db/queries/own-exams'
import { formatDateTime, messages } from '@/lib/i18n'
import { getStudentToday } from '@/lib/lectures'
import { klass, member, unchanged, user, year } from '../academics/world'
import { addedByMistake, leaves, newAttempt, submitted } from '../exam-taking/world'
import { newExam, newMakeup, newStudent, publish, school, type School } from '../exams/world'
import { lecture, type TestLecture } from '../lectures/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/student/dashboard',
  useRouter: () => ({}),
}))

const texts = messages.dashboard
const t = messages.examTaking
const NOW = new Date()
/** Hours from now */
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000)
const page = async () => renderToStaticMarkup(await StudentDashboardPage())
const titles = (html: string) => [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map(([, title]) => title)
beforeEach(clearCookies)

/** Published, from and until in hours from now */
const newOne = async (s: School, from: number, to: number, data: Parameters<typeof newExam>[1] = { type: 'ADDITIONAL', percentage: 5 }) => {
  const id = await newExam(s.offeringId, data)
  await publish(id, { startsAt: at(from), endsAt: at(to), durationMinutes: 30, publishedAt: at(-300) })
  return id
}
const ids = async (studentId: string, now = NOW) => {
  const { running, open, next } = await currentExams(db, studentId, now)
  return { running: running.map((exam) => exam.id), open: open.map((exam) => exam.id), next: next && next.id }
}
const NONE = { running: [], open: [], next: null }

describe('the exams on the main page of a student', () => {
  it('are none of the drafts, cancelled, past, submitted and foreign ones', async () => {
    const [s, other] = [await school(1), await school(1)]
    const [ali] = s.students
    await newExam(s.offeringId, { startsAt: at(-1), endsAt: at(1), durationMinutes: 30 })
    await newOne(s, -1, 1, { cancelledAt: at(-2) })
    await newOne(s, -3, -2)
    await newOne(other, -1, 1)
    await newOne(other, 1, 2)
    const done = await newOne(s, -1, 1)
    await submitted(await newAttempt(done, ali, { startedAt: at(-0.5), endsAt: at(0.1) }), at(-0.2))
    expect(await ids(ali)).toEqual(NONE)
  })

  it('open at the start and close at the end', async () => {
    const s = await school(1)
    const id = await newOne(s, 1, 2)
    const [ali] = s.students
    expect(await ids(ali, new Date(at(1).getTime() - 1))).toEqual({ ...NONE, next: id })
    expect(await ids(ali, at(1))).toEqual({ ...NONE, open: [id] })
    expect(await ids(ali, new Date(at(2).getTime() - 1))).toEqual({ ...NONE, open: [id] })
    expect(await ids(ali, at(2))).toEqual(NONE)
  })

  it('are those that count before demo exams, then the nearest', async () => {
    const s = await school(1)
    const demo = await newOne(s, -5, 1, {})
    const [late, soon] = [await newOne(s, -1, 5), await newOne(s, -1, 3)]
    await newOne(s, 1, 2, {})
    await newOne(s, 30, 31)
    const next = await newOne(s, 20, 21)
    expect(await ids(s.students[0])).toEqual({ running: [], open: [soon, late, demo], next })
    await db.exam.updateMany({ where: { offeringId: s.offeringId, type: 'ADDITIONAL', startsAt: { gt: NOW } }, data: { publishedAt: null } })
    expect((await currentExams(db, s.students[0], NOW)).next).toMatchObject({ type: 'DEMO' })
  })

  it('have a makeup exam only for its own student', async () => {
    const s = await school(3)
    const [ali, sara, omar] = s.students
    await publish(s.midterm, { startsAt: at(-50), endsAt: at(-49), publishedAt: at(-300) })
    await newMakeup(s, ali, at(-1), at(1))
    await newMakeup(s, sara, at(3), at(4))
    expect(await ids(ali)).toEqual({ ...NONE, open: [s.midterm] })
    expect(await ids(sara)).toEqual({ ...NONE, next: s.midterm })
    expect(await ids(omar)).toEqual(NONE)
  })

  it('are the same as on the list of exams, also for a student who left or was added by mistake', async () => {
    const s = await school(2)
    const [ali, sara] = s.students
    const gone = await newStudent(s)
    const wrong = await newStudent(s)
    await leaves(gone, hebronNow(at(-48)).day)
    await addedByMistake(wrong)
    const running = await newOne(s, -1, 3)
    await newOne(s, -1, 2)
    await newOne(s, -1, 2, {})
    await newOne(s, 5, 6)
    await newAttempt(running, ali, { startedAt: at(-0.2), endsAt: at(0.3) })
    for (const student of [ali, sara, gone, wrong]) {
      const { running: own, open, next } = await currentExams(db, student, NOW)
      expect(own).toEqual(await runningExams(db, student, NOW))
      const byId = (rows: { id: string }[]) => rows.map((exam) => exam.id).sort()
      expect(byId([...own, ...open])).toEqual(byId((await ownExamPage(db, student, 'NOW', 1, NOW)).items))
      expect(next).toEqual((await ownExamPage(db, student, 'NEXT', 1, NOW)).items[0] ?? null)
    }
    expect((await ids(ali)).running).toEqual([running])
    expect(await ids(gone)).toEqual(NONE)
    expect(await ids(wrong)).toEqual(NONE)
  })
})

describe('the lectures on the main page of a student', () => {
  const DAY = '2095-03-07'
  let ali: string
  let l: Record<'early' | 'late' | 'cancelled' | 'next', TestLecture>
  const on = async (day: string, time: string, id = ali) => {
    const { today, next } = await getStudentToday(id, { day, time })
    const when = (row: { day: string; start: string }) => `${row.day} ${row.start}`
    return { today: today.map(when), next: next && when(next) }
  }
  const when = (row: TestLecture) => `${row.day} ${row.start}`

  beforeAll(async () => {
    const c = await klass(await year(2094), 1, ['فقه@1', 'نحو@1'])
    ali = await user('STUDENT', 'Ali')
    await member(ali, c, [c.o['فقه@1']], '2094-09-01')
    const offering = c.o['فقه@1']
    l = {
      early: await lecture(offering, `${DAY} 10:00-11:00`),
      late: await lecture(offering, `${DAY} 14:00-15:00`),
      cancelled: await lecture(offering, '2095-03-08 10:00-11:00', { status: 'CANCELLED' }),
      next: await lecture(offering, '2095-03-09 10:00-11:00'),
    }
    await lecture(offering, `${DAY} 12:00-13:00`, { status: 'MISTAKE' })
    await lecture(c.o['نحو@1'], `${DAY} 08:00-09:00`) // The student does not take this subject
  })

  it('are those of today until they end, then the next one that takes place', async () => {
    expect(await on(DAY, '00:00')).toEqual({ today: [when(l.early), when(l.late)], next: null })
    expect(await on(DAY, '10:59')).toEqual({ today: [when(l.early), when(l.late)], next: null })
    expect(await on(DAY, '11:00')).toEqual({ today: [when(l.late)], next: null })
    expect(await on(DAY, '15:00')).toEqual({ today: [], next: when(l.next) })
    expect(await on('2095-03-08', '09:00')).toEqual({ today: [when(l.cancelled)], next: when(l.next) })
    expect(await on('2095-03-09', '11:00')).toEqual({ today: [], next: null })
    expect(await on(DAY, '00:00', await user('STUDENT', 'Omar'))).toEqual({ today: [], next: null })
  })
})

describe('the main page of a student', () => {
  it('shows the note only without a current subject', async () => {
    const { noCurrentSubjects } = messages.academics.note
    await logIn(await user('STUDENT'))
    expect(await unchanged(page)).toContain(noCurrentSubjects)
    await logIn((await school(1)).students[0])
    expect(await page()).not.toContain(noCurrentSubjects)
  })

  it('shows the exam that is open, the next exam and the lecture before the sections', async () => {
    const [s, other] = [await school(2), await school(1)]
    const [ali, sara] = s.students
    const running = await newOne(s, -1, 3)
    const attempt = await newAttempt(running, ali, { startedAt: at(-0.2), endsAt: at(0.5) })
    const [open, next] = [await newOne(s, -1, 2), await newOne(s, 5, 6)]
    const [draft, foreign] = [await newExam(s.offeringId, { startsAt: at(1), endsAt: at(2) }), await newOne(other, -1, 2)]
    const own = await lecture(s.offeringId, `${hebronNow(NOW).day} 00:00-23:59`)
    await logIn(ali)
    const html = await unchanged(page)

    expect(titles(html)).toEqual([t.runningNow, texts.openExam, texts.nextExam, texts.today, texts.all])
    expect(html).toContain(`href="/exams/${running}/attempt"`)
    expect(html).toMatch(new RegExp(`aria-label="${t.start}: [^"]+"[^>]*href="/exams/${open}"|href="/exams/${open}"[^>]*aria-label="${t.start}: `))
    expect(html).toContain(`href="/exams/${next}"`)
    expect(html).toContain(formatDateTime(at(5)))
    for (const secret of [draft, foreign, attempt, own.id, sara]) expect(html).not.toContain(secret)
    expect(findSecrets(html)).toEqual([])

    await logIn(sara)
    const theirs = await page()
    expect(theirs).not.toContain(t.runningNow)
    expect(titles(theirs)).toEqual([texts.openExam, texts.openExam, texts.nextExam, texts.today, texts.all])
  })

  it('says nothing about a submitted exam and its result, before and after the release', async () => {
    const s = await school(1)
    const [ali] = s.students
    await publish(s.midterm, { startsAt: at(-100), endsAt: at(-90), publishedAt: at(-300) })
    await submitted(await newAttempt(s.midterm, ali, { startedAt: at(-99), endsAt: at(-98) }), at(-98.5))
    const waiting = await newOne(s, -1, 2)
    await submitted(await newAttempt(waiting, ali, { startedAt: at(-0.9), endsAt: at(-0.5) }), at(-0.6))
    await logIn(ali)
    const html = await page()
    expect(titles(html)).toEqual([texts.all])
    for (const id of [s.midterm, waiting]) expect(html).not.toContain(id)
  })

  it('is only for students', async () => {
    for (const role of ['ADMIN', 'TEACHER'] as const) {
      await logInAs(role)
      expect(await redirectOf(StudentDashboardPage)).toBe('/403')
    }
  })
})
