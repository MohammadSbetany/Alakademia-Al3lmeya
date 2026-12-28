import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import QuestionReportsPage from '@/app/admin/question-reports/page'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { reportQuestion } from '@/lib/practice/report-question'
import { setReportsClosed } from '@/lib/practice/reports'
import { saved } from '../academics/world'
import { as, content, newQuestion, newVersion, school } from '../exams/world'
import { logIn, logInAs } from '../setup/log-in'
import { banks, made, save, student } from './world'

// The page uses the real clock
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({}),
  usePathname: () => '/',
}))

const t = messages.questionReports
beforeEach(clearCookies)

const page = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await QuestionReportsPage({ searchParams: Promise.resolve(query) }))

describe('the admin page of the reports', () => {
  let s: Awaited<ReturnType<typeof banks>>
  let questionId: string
  const TEXT = '<script>alert(1)</script> الإجابة خاطئة'
  beforeAll(async () => {
    s = await banks(2, 5)
    const id = await made(s.student, s.subjects[0], new Date())
    await saved(save(s.student, id, [], true, new Date()))
    await saved(reportQuestion(student(s.student, new Date()), { practiceExamId: id, place: 1, text: TEXT }))
    ;({ questionId } = await db.questionReport.findFirstOrThrow({ where: { studentId: s.student } }))
  })

  it('has the question, the report as plain text, and the reported version after an edit', async () => {
    await logIn(s.admin)
    let html = await page()
    const { fullName } = await db.user.findUniqueOrThrow({ where: { id: s.student } })
    for (const text of [fullName, 'تدريب', messages.examsNew.correctAnswer, t.action.close, t.action.edit, messages.questionBank.action.hide]) {
      expect(html).toContain(text)
    }
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).not.toContain('<script>alert')
    expect(html).toContain(`/admin/question-bank/${s.subjects[0]}/questions/${questionId}`)
    expect(html).not.toContain(t.edited)

    await newVersion(s, questionId, content('نص جديد للسؤال'))
    await db.question.update({ where: { id: questionId }, data: { hiddenAt: new Date() } })
    html = await page()
    expect(html).toContain('نص جديد للسؤال')
    expect(html).toContain(t.edited)
    expect(html).toContain(messages.practiceNew.reportedText)
    expect(html).toContain(messages.questionBank.hidden)
    expect(html).not.toContain(messages.questionBank.action.hide)
  })

  it('filters by subject and state, with "undo" for what was closed together', async () => {
    await logIn(s.admin)
    expect(await page({ subject: s.subjects[1] })).toContain(t.empty)
    expect(await page({ state: 'closed', subject: s.subjects[0] })).toContain(t.empty)
    expect(await page({ subject: 'x', page: '-1' })).toContain(t.action.close)

    const reportIds = (await db.questionReport.findMany({ where: { questionId } })).map(({ id }) => id)
    await saved(setReportsClosed(as(s.admin, 'ADMIN', new Date()), { questionId, reportIds, closed: true }))
    expect(await page()).toContain(t.empty)
    const html = await page({ state: 'closed' })
    expect(html).toContain(messages.practiceNew.closedBy.split('{')[0])
    expect(html.match(new RegExp(`>${messages.exams.action.undo}<`, 'g'))).toHaveLength(1)
    expect(html).not.toContain(`>${t.action.close}<`)
  })

  it('says that a report came from an exam, with a link to it, and nothing more about it (6.9)', async () => {
    const x = await school(1)
    const id = await newQuestion(x)
    const report = (version: number, examId: string | null) => db.questionReport.create({
      data: { studentId: x.students[0], questionId: id, version, examId, day: new Date('2026-11-01'), text: 'خطأ', createdAt: new Date(version) },
    })
    await logIn(x.admin)
    const n = messages.practiceNew
    await report(1, null)
    expect(await page({ subject: x.subjectId })).not.toContain(n.fromExam)

    await newVersion(x, id, content())
    await report(2, x.midterm)
    let html = await page({ subject: x.subjectId })
    expect(html.split(n.fromExam)).toHaveLength(2)
    expect(html).toContain(`href="/admin/exams/${x.midterm}"`)
    expect(html).not.toContain(n.otherInExam)
    // The bank goes on, and the exam keeps its version
    await newVersion(x, id, content())
    html = await page({ subject: x.subjectId })
    expect(html).toContain(n.otherInExam)
    expect(html).toContain(t.edited)
  })

  it.each(['TEACHER', 'STUDENT'] as const)('is not for a %s', async (role) => {
    await logInAs(role)
    expect(await redirectOf(page)).toBe('/403')
  })
})
