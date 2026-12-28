import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { searchAttemptsAction } from '@/app/actions/exams'
import IntroAnswersPage from '@/app/admin/exams/[id]/intro-answers/page'
import AdminExamPage from '@/app/admin/exams/[id]/page'
import AdminAttemptPage from '@/app/admin/exams/[id]/students/[studentId]/page'
import MakeupRequestsPage from '@/app/admin/makeup-requests/page'
import RecordPage from '@/app/admin/students/[id]/page'
import TeacherExamPage from '@/app/teacher/exams/[id]/page'
import TeacherAttemptPage from '@/app/teacher/exams/[id]/students/[studentId]/page'
import { readAttemptSearch, saveAttemptSearch } from '@/lib/accounts'
import { db } from '@/lib/db'
import { removeQuestion } from '@/lib/exams'
import { getIntroAnswerPage, getRecordAttempts } from '@/lib/exams/attempt-views'
import { messages } from '@/lib/i18n'
import { insist, saved, user } from '../academics/world'
import { newRequest, published, school, T, type School } from '../exams/world'
import { logIn } from '../setup/log-in'
import { admin, at, begin, leaves, newIntro, option, student } from './world'

// The pages of admin and teachers about attempts (Requirement 12) and the answers before the exam (18.8, 18.9)

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({}),
}))
// Its text is not what these tests are about, and the header needs a browser
vi.mock('@/components/layout/Navigation', () => ({ Navigation: () => null }))

const t = messages.examAttempts
const labels = messages.examTakingNew
const HTML = '<img src=x onerror=alert(1)>'
const NOW = at('10:42')

let s: School
/** Has not started, submitted, running, and one whose time was over */
let none: string, sent: string, runs: string, time: string
let questions: string[]
let open: string, boxes: string
beforeAll(async () => {
  s = await school(4)
  await published(s, 3)
  ;[none, sent, runs, time] = s.students
  const names = { [none]: 'أحمد', [sent]: 'جمال', [runs]: 'بلال', [time]: 'داود' }
  for (const [id, fullName] of Object.entries(names)) await db.user.update({ where: { id }, data: { fullName } })
  const x = await begin(sent, s.midterm, at('09:00'))
  questions = x.page.ids
  await x.page.save(student(sent, at('09:08')), [x.page.choice(questions[0], await option(questions[0], true))])
  await x.page.save(student(sent, at('09:10')), [x.page.choice(questions[1], await option(questions[1], false))], { submit: true })
  await begin(time, s.midterm, at('09:00'))
  await begin(runs, s.midterm, at('10:30'))
  // Added after the starts, which these helpers make without answers to them
  open = await newIntro(s.midterm, 1, { text: 'أين تسكن؟', required: false })
  boxes = await newIntro(s.midterm, 2, { type: 'CHECKBOXES', text: 'ماذا قرأت؟', boxes: ['الكتاب', 'الملخص'], required: false })
  for (const [studentId, text] of [[sent, HTML], [time, 'في الخليل'], [runs, 'في القدس']]) {
    const { id: attemptId } = await db.examAttempt.findFirstOrThrow({ where: { studentId } })
    await db.examIntroAnswer.createMany({
      data: [{ attemptId, questionId: open, text, boxes: [] }, { attemptId, questionId: boxes, boxes: [1] }],
    })
  }
  // After the clock of the queries, so sessions are valid and November 10 is now
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
})
afterAll(() => vi.useRealTimers())

type Query = Record<string, string>
const html = async (page: Promise<ReactNode>) => renderToStaticMarkup(await page)

const examPage = async (who: 'admin' | 'teacher', query: Query = {}, examId = s.midterm, userId = who === 'admin' ? s.admin : s.teacher) => {
  await logIn(userId)
  const page = who === 'admin' ? AdminExamPage : TeacherExamPage
  return html(page({ params: Promise.resolve({ id: examId }), searchParams: Promise.resolve(query) }))
}
/** Only the section "محاولات الطلاب" */
const list = async (...args: Parameters<typeof examPage>) =>
  /<section aria-labelledby="attempts".*?<\/section>/s.exec(await examPage(...args))![0]
const names = (section: string) => ['أحمد', 'بلال', 'جمال', 'داود'].filter((name) => section.includes(`>${name}<`))

const attemptPage = (Page: typeof AdminAttemptPage, studentId: string, examId = s.midterm) =>
  Page({ params: Promise.resolve({ id: examId, studentId }) })
const attempt = async (who: 'admin' | 'teacher', studentId: string) => {
  await logIn(who === 'admin' ? s.admin : s.teacher)
  return html(attemptPage(who === 'admin' ? AdminAttemptPage : TeacherAttemptPage, studentId))
}
const introPage = (query: Query = {}, examId = s.midterm) =>
  IntroAnswersPage({ params: Promise.resolve({ id: examId }), searchParams: Promise.resolve(query) })
const intro = async (query?: Query) => {
  await logIn(s.admin)
  return html(introPage(query))
}

/** The answer of notFound() */
const isNotFound = (run: Promise<unknown>) => expect(run).rejects.toMatchObject({ digest: expect.stringContaining('404') })

describe('the list on the exam page (12.1, 12.2)', () => {
  it.each(['admin', 'teacher'] as const)('has the totals, states and links for %s', async (who) => {
    const section = await list(who)
    expect(names(section)).toEqual(['أحمد', 'بلال', 'جمال', 'داود'])
    for (const [label, count] of [[t.state.NOT_YET, 1], [t.state.RUNNING, 1], [t.state.SUBMITTED, 1], [t.state.TIME, 1], [t.state.MISSED, 0]] as const) {
      expect(section).toContain(`<li>${label}: <span class="font-bold">${count}</span></li>`)
    }
    expect(section).toContain(`href="/${who}/exams/${s.midterm}/students/${sent}"`)
    expect(section).not.toContain(`students/${none}`) // No attempt, so nothing to open
  })

  it('marks a student whose account is not active, only for admin (12.5)', async () => {
    const mark = `>${messages.examsNew.inactive}<`
    const card = (section: string, name: string) => section.split('<li ').find((part) => part.includes(`>${name}<`))!
    expect(await list('admin')).not.toContain(mark)
    try {
      await db.user.updateMany({ where: { id: { in: [runs, sent] } }, data: { deactivatedAt: NOW } })
      const section = await list('admin')
      expect(card(section, 'بلال')).toContain(`>${t.state.RUNNING}<`)
      expect(card(section, 'بلال')).toContain(mark)
      expect(card(section, 'بلال')).toContain(labels.runsInactive)
      expect(card(section, 'جمال')).toContain(mark)
      expect(card(section, 'جمال')).not.toContain(labels.runsInactive)
      expect(card(section, 'داود')).not.toContain(mark)
      const teachers = await examPage('teacher')
      for (const text of [mark, labels.runsInactive]) expect(teachers).not.toContain(text)
    } finally {
      await db.user.updateMany({ where: { id: { in: [runs, sent] } }, data: { deactivatedAt: null } })
    }
  })

  it('searches by name and filters by class and state', async () => {
    await logIn(s.teacher)
    const form = new FormData()
    for (const [name, value] of Object.entries({ examId: s.midterm, search: 'جم', class: '', state: 'SUBMITTED' })) form.set(name, value)
    // The name is not in the address
    expect(await redirectOf(() => searchAttemptsAction(form))).toBe(`/teacher/exams/${s.midterm}?state=SUBMITTED#attempts`)
    expect(names(await list('teacher'))).toEqual(['جمال'])
    expect(await readAttemptSearch('teacher', s.final)).toBe('')
    await saveAttemptSearch('teacher', s.midterm, '')
    expect(names(await list('teacher', { state: 'RUNNING' }))).toEqual(['بلال'])
    expect(names(await list('teacher', { class: s.classId }))).toHaveLength(4)
    expect(await list('teacher', { class: randomUUID() })).toContain(t.none)
    await saveAttemptSearch('admin', s.midterm, 'لا أحد')
    expect(await list('admin')).toContain(t.none)
    await saveAttemptSearch('admin', s.midterm, '')
    // Wrong values count as "all"
    expect(names(await list('admin', { class: 'x', state: 'NOPE', page: '-1' }))).toHaveLength(4)
  })

  it('has pages of 20, with the filter in the address', async () => {
    const x = await school(21)
    await published(x, 1)
    const first = await list('admin', {}, x.midterm)
    expect(first).toContain(`/admin/exams/${x.midterm}?page=2#attempts`)
    expect((await list('admin', { page: '2' }, x.midterm)).split('<h3').length - 1).toBe(1)
    expect(await list('admin', { state: 'NOT_YET' }, x.midterm)).toContain('?state=NOT_YET&amp;page=2#attempts')
    const empty = await school(0)
    expect(await list('admin', {}, empty.midterm)).toContain(t.none)
  })
})

describe('the attempts of one student (12.3 to 12.6)', () => {
  it.each(['admin', 'teacher'] as const)('shows answers, correct answers and points to %s before the release', async (who) => {
    const page = await attempt(who, sent)
    expect(page).toContain(t.notVisible)
    expect(page).toContain('نقاط الطالب: 1 من 3')
    expect(page).toContain(labels.studentAnswer)
    expect(page).toContain(messages.examTaking.correctOne)
    expect(page).not.toContain(messages.examTaking.yours)
  })

  it('drops the note after the release', async () => {
    vi.setSystemTime(T('11-12T12:00'))
    expect(await attempt('teacher', sent)).not.toContain(t.notVisible)
    vi.setSystemTime(NOW)
  })

  it.each(['admin', 'teacher'] as const)('shows %s a running attempt without questions and answers', async (who) => {
    const page = await attempt(who, runs)
    expect(page).toContain(t.state.RUNNING)
    expect(page).toContain(labels.answerCount)
    for (const hidden of ['سؤال ', messages.examTaking.correctOne, 'في القدس', labels.introAnswers, 'نقاط الطالب']) {
      expect(page).not.toContain(hidden)
    }
  })

  it('shows the answers before the exam only to admin, as plain text', async () => {
    const page = await attempt('admin', sent)
    for (const text of ['أين تسكن؟', '&lt;img src=x onerror=alert(1)&gt;', 'الملخص']) expect(page).toContain(text)
    expect(page).not.toContain(HTML)
    const theirs = await attempt('teacher', sent)
    for (const text of ['أين تسكن؟', 'onerror', 'الملخص']) expect(theirs).not.toContain(text)
  })

  it('has no button, form or field', async () => {
    for (const page of [await attempt('admin', sent), await attempt('teacher', sent)]) {
      expect(page).not.toMatch(/<(button|form|input|select|textarea)\b/)
    }
  })

  it('refuses another teacher, students, visitors, and unknown IDs', async () => {
    const other = await user('TEACHER')
    const unknown = randomUUID()
    for (const userId of [other, sent, none]) {
      await logIn(userId)
      expect(await redirectOf(() => attemptPage(TeacherAttemptPage, sent))).toBe('/403')
      expect(await redirectOf(() => attemptPage(AdminAttemptPage, sent))).toBe('/403')
    }
    await logIn(s.teacher)
    for (const [studentId, examId] of [[unknown, s.midterm], [sent, unknown], ['x', s.midterm], [sent, 'x'], [none, s.midterm]]) {
      expect(await redirectOf(() => attemptPage(TeacherAttemptPage, studentId, examId))).toBe('/403')
    }
    await logIn(s.admin)
    for (const [studentId, examId] of [[unknown, s.midterm], [sent, unknown], ['x', s.midterm], [sent, 'x'], [none, s.midterm]]) {
      await isNotFound(attemptPage(AdminAttemptPage, studentId, examId))
    }
    clearCookies()
    for (const Page of [AdminAttemptPage, TeacherAttemptPage]) {
      expect(await redirectOf(() => attemptPage(Page, sent))).toBe('/login')
    }
  })

  it('is linked from the makeup requests and the academic record', async () => {
    await newRequest(s, sent)
    await logIn(s.admin)
    const href = `href="/admin/exams/${s.midterm}/students/${sent}"`
    expect(await html(MakeupRequestsPage({ searchParams: Promise.resolve({}) }))).toContain(href)
    const record = await html(RecordPage({ params: Promise.resolve({ id: sent }) }))
    expect(record).toContain(href)
    expect(record).toContain(t.counts)
  })
})

describe('the answers before the exam (18.8, 18.9)', () => {
  it('and the record of a student are read only for admin, also without the page', async () => {
    const teacher = { id: s.teacher, role: 'TEACHER' } as const
    expect(await getIntroAnswerPage(teacher, s.midterm, {})).toBeNull()
    expect(await getRecordAttempts(teacher, sent)).toEqual([])
  })

  it('is linked from the exam page of admin only', async () => {
    const href = `/admin/exams/${s.midterm}/intro-answers`
    expect(await examPage('admin')).toContain(href)
    expect(await examPage('teacher')).not.toContain('intro-answers')
    expect(await examPage('admin', {}, s.final)).not.toContain('intro-answers')
  })

  it('has one question at a time, with name, class and answer', async () => {
    const first = await intro()
    for (const text of ['جمال', 'داود', 'بلال', 'في الخليل', '&lt;img src=x onerror=alert(1)&gt;']) expect(first).toContain(text)
    expect(first).not.toContain(HTML)
    const second = await intro({ question: boxes })
    expect(second).toContain('<li class="wrap-anywhere"><span dir="auto">الملخص</span></li>')
    expect(second).not.toContain('في الخليل')
    // A question that is not of this exam gives the first one
    expect(await intro({ question: randomUUID() })).toContain('في الخليل')
  })

  it('filters by class', async () => {
    expect(await intro({ class: s.classId })).toContain('في الخليل')
    expect(await intro({ class: randomUUID() })).toContain(labels.noIntroAnswers)
  })

  it('has pages of 20', async () => {
    const x = await school(21)
    await published(x, 1)
    const attempts = []
    for (const id of x.students) attempts.push((await begin(id, x.midterm, at('09:00'))).attemptId)
    const question = await newIntro(x.midterm, 1, { required: false })
    await db.examIntroAnswer.createMany({
      data: attempts.map((attemptId) => ({ attemptId, questionId: question, text: 'نعم', boxes: [] })),
    })
    await logIn(x.admin)
    const page = (query: Query) => html(introPage(query, x.midterm))
    expect((await page({})).split('<h3').length - 1).toBe(20)
    expect((await page({ page: '2' })).split('<h3').length - 1).toBe(1)
    expect(await page({})).toContain(`question=${question}&amp;page=2`)
  })

  it('refuses a teacher, students and visitors, and does not know a wrong exam', async () => {
    for (const userId of [s.teacher, sent]) {
      await logIn(userId)
      expect(await redirectOf(() => introPage())).toBe('/403')
    }
    await logIn(s.admin)
    for (const id of [randomUUID(), 'x']) await isNotFound(introPage({}, id))
    clearCookies()
    expect(await redirectOf(() => introPage())).toBe('/login')
  })
})

// Last: they change the exam of the other tests
describe('after a change', () => {
  it('shows a removed question only to admin', async () => {
    await saved(insist((confirmed) =>
      removeQuestion(admin(s, '10:41'), { examId: s.midterm, examQuestionId: questions[1], take: true, confirmed })))
    expect(await attempt('admin', sent)).toContain(labels.removedQuestions)
    const theirs = await attempt('teacher', sent)
    expect(theirs).not.toContain(labels.removedQuestions)
    expect(theirs).toContain('نقاط الطالب: 1 من 2')
  })

  it('refuses a teacher after the assignment ended, and leaves the record to admin', async () => {
    await leaves(time, '2026-11-01')
    await logIn(s.teacher)
    expect(await redirectOf(() => attemptPage(TeacherAttemptPage, time))).toBe('/403')
    await db.teacherAssignment.updateMany({
      where: { teacherId: s.teacher }, data: { endedOn: new Date('2026-11-09'), endedById: s.admin },
    })
    await logIn(s.teacher)
    expect(await redirectOf(() => attemptPage(TeacherAttemptPage, sent))).toBe('/403')
    expect(await redirectOf(() => TeacherExamPage({ params: Promise.resolve({ id: s.midterm }) }))).toBe('/403')
    expect(await attempt('admin', time)).toContain(t.state.TIME)
  })
})
