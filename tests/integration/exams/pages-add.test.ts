import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomQuestionsAction, searchExamQuestionsAction } from '@/app/actions/exam-picks'
import AdminAddPage from '@/app/admin/exams/[id]/questions/add/page'
import TeacherAddPage from '@/app/teacher/exams/[id]/questions/add/page'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { formData } from '../setup/people'
import { content, newExam, newQuestion, putIn, school, starts, T, type School } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

const texts = messages.exams
type Query = Record<string, string>
const props = (id: string, query: Query = {}) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })
const asAdmin = async (id: string, query?: Query) => renderToStaticMarkup(await AdminAddPage(props(id, query)))
const asTeacher = async (id: string, query?: Query) => renderToStaticMarkup(await TeacherAddPage(props(id, query)))

let s: School
let other: School
let exam: string
let inExam: string

beforeAll(async () => {
  s = await school(1)
  other = await school(0)
  exam = await newExam(s.offeringId, { name: 'الوحدة' })
  inExam = await newQuestion(s, content('سؤال في الامتحان', { difficulty: 'EASY' }))
  await putIn(exam, inExam)
  await newQuestion(s, content('سؤال متاح', { difficulty: 'EASY' }))
  await newQuestion(s, content('سؤال في النهائي', { difficulty: 'HARD' }))
  await newQuestion(s, content('سؤال مخفي'), { hiddenAt: T('09-02T08:00') })
  await putIn(s.final, await newQuestion(s, content('سؤال الأستاذ', { difficulty: 'MEDIUM' })))
  await putIn(other.midterm, await newQuestion(other, content('سؤال غيري')))
})

beforeEach(clearCookies)

describe('the bank on the page that adds questions', () => {
  it('has no hidden question, marks those in the exam, and searches without the address (8.1)', async () => {
    await logIn(s.teacher)
    const html = await asTeacher(exam)
    expect(html).not.toContain('سؤال مخفي')
    expect(html).not.toContain('سؤال غيري')
    const cards = html.split('<article').slice(1)
    expect(cards).toHaveLength(4)
    expect(cards.filter((card) => card.includes(texts.inExam))).toEqual([expect.stringContaining('سؤال في الامتحان')])
    expect(html).not.toContain('name="hidden"')
    expect(findSecrets(html)).toEqual([])

    const form = formData({ examId: exam, search: 'متاح', difficulty: 'EASY', used: '' })
    expect(await redirectOf(() => searchExamQuestionsAction(form))).toBe(`/teacher/exams/${exam}/questions/add?difficulty=EASY`)
    const found = await asTeacher(exam, { difficulty: 'EASY' })
    expect(found.split('<article')).toHaveLength(2)
    expect(found).toContain('سؤال متاح')
  })

  it('is closed for a teacher after a start and for a cancelled exam (10.1)', async () => {
    const started = await newExam(s.offeringId)
    await starts(started, s.students[0])
    await logIn(s.teacher)
    expect(await redirectOf(() => asTeacher(started))).toBe(`/teacher/exams/${started}`)
    await logInAs('ADMIN')
    expect(await asAdmin(started)).toContain(texts.action.random)
    const cancelled = await newExam(s.offeringId, { cancelledAt: T('11-02T09:00') })
    expect(await redirectOf(() => asAdmin(cancelled))).toBe(`/admin/exams/${cancelled}`)
  })

  it('offers to copy only from exams of the subject that the user may open (8.6)', async () => {
    await logIn(s.teacher)
    const html = await asTeacher(exam, { mode: 'copy' })
    expect(html.split('type="radio"')).toHaveLength(2)
    expect(html).toContain(texts.type.FINAL)
    expect(html).toContain(fillText(messages.examsNew.toAdd, { count: 1 }))
  })

  it('is only for the right people', async () => {
    await logIn(s.teacher)
    for (const id of [other.midterm, randomUUID(), 'x']) expect(await redirectOf(() => asTeacher(id))).toBe('/403')
    expect(await redirectOf(() => asAdmin(exam))).toBe('/403')
    await logInAs('STUDENT')
    expect(await redirectOf(() => asTeacher(exam))).toBe('/403')
    clearCookies()
    expect(await redirectOf(() => asTeacher(exam))).toBe('/login')
  })
})

describe('the admin page', () => {
  itIsOnlyForAdmins(() => asAdmin(exam))
})

describe('the random selection (8.2 to 8.4)', () => {
  const pick = (numbers: Partial<{ easy: string; medium: string; hard: string; includeUsed: boolean }>, examId = exam) =>
    randomQuestionsAction({ examId, easy: '', medium: '', hard: '', includeUsed: false, ...numbers })
  const textsOf = async (result: ReturnType<typeof pick>) => {
    const outcome = await result
    if (!outcome.success) return outcome
    return outcome.data.rows.map((row) => row.text)
  }

  it('gives other questions than those of the exam and of the offering, unless asked', async () => {
    await logIn(s.teacher)
    const both = await textsOf(pick({ easy: '١', hard: '1' }))
    // The order is random, because the exam keeps it and students must not see the difficulty in it (12.5)
    expect(Array.isArray(both) && both.toSorted()).toEqual(['سؤال متاح', 'سؤال في النهائي'].toSorted())
    expect(await pick({ medium: '1' })).toEqual({
      success: false, error: 'exams.notEnough', params: { easy: '1', medium: '0', hard: '1' },
    })
    expect(await textsOf(pick({ medium: '1', includeUsed: true }))).toEqual(['سؤال الأستاذ'])
    expect(await db.examQuestion.count({ where: { examId: exam } })).toBe(1)
  })

  it('refuses no number, a wrong one and too many', async () => {
    await logIn(s.teacher)
    for (const numbers of [{}, { easy: '0' }, { easy: '-1' }, { easy: '1.5' }]) {
      expect(await pick(numbers)).toEqual({ success: false, error: 'exams.countRequired' })
    }
    expect(await pick({ easy: '201' })).toEqual({ success: false, error: 'exams.tooManyQuestions' })
  })

  it('gives nothing for another exam, a student, a visitor, or a teacher after a start', async () => {
    const refused = { success: false, error: 'auth.actionForbidden' }
    await logIn(s.teacher)
    expect(await pick({ easy: '1' }, other.midterm)).toEqual(refused)
    expect(await pick({ easy: '1' }, randomUUID())).toEqual(refused)
    const started = await newExam(s.offeringId)
    expect(await pick({ easy: '1' }, started)).toMatchObject({ success: true })
    await starts(started, s.students[0])
    expect(await pick({ easy: '1' }, started)).toEqual(refused)
    await logInAs('STUDENT')
    expect(await pick({ easy: '1' })).toEqual(refused)
    clearCookies()
    expect(await redirectOf(() => pick({ easy: '1' }))).toBe('/login')
  })
})
