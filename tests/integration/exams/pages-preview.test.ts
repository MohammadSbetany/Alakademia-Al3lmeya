import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import AdminPreviewPage from '@/app/admin/exams/[id]/preview/page'
import TeacherPreviewPage from '@/app/teacher/exams/[id]/preview/page'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logIn, logInAs } from '../setup/log-in'
import { hidesAnswers } from './secrets'
import { content, newExam, newQuestion, putIn, school, type School } from './world'

const labels = messages.examsNew
const props = (id: string) => ({ params: Promise.resolve({ id }) })
const asAdmin = async (id: string) => renderToStaticMarkup(await AdminPreviewPage(props(id)))
const asTeacher = async (id: string) => renderToStaticMarkup(await TeacherPreviewPage(props(id)))

let s: School
let other: School
let exam: string

beforeAll(async () => {
  s = await school(0)
  other = await school(0)
  exam = await newExam(s.offeringId, { durationMinutes: 30, shuffleOptions: true })
  await putIn(exam, await newQuestion(s, content('السؤال الأول', { correct: 2 })), { points: '2.5' })
  await putIn(exam, await newQuestion(s, content('السؤال الثاني')))
  await putIn(exam, await newQuestion(s, content('سؤال محذوف')), { state: 'REMOVED' })
  await db.examIntroQuestion.create({
    data: {
      examId: exam, seriesId: randomUUID(), position: 1, type: 'CHECKBOXES', text: 'الشروط', boxes: ['أوافق عليها'],
      required: true, createdAt: new Date(),
    },
  })
})

beforeEach(clearCookies)

describe('the preview', () => {
  it('shows the questions before the exam first, then those of the students (9.10, 16.8)', async () => {
    await logIn(s.teacher)
    const html = await asTeacher(exam)
    for (const part of ['الشروط', 'أوافق عليها', 'السؤال الأول', 'ثالث السؤال الأول', '2.5', labels.shuffledOptions]) {
      expect(html).toContain(part)
    }
    expect(html.indexOf('أوافق عليها')).toBeLessThan(html.indexOf('السؤال الأول'))
    expect(html.indexOf('السؤال الأول')).toBeLessThan(html.indexOf('السؤال الثاني'))
    for (const part of ['سؤال محذوف', labels.correctAnswer, labels.shuffledQuestions]) expect(html).not.toContain(part)
  })

  it('does not change when only the correct answers change, and saves nothing (12.5)', async () => {
    await logIn(s.teacher)
    const before = await db.examQuestion.findMany({ where: { examId: exam } })
    expect(await hidesAnswers(() => asTeacher(exam))).toBe(true)
    expect(await db.examQuestion.findMany({ where: { examId: exam } })).toEqual(before)
  })

  it('is only for admin and the teachers of the offering', async () => {
    await logIn(s.teacher)
    for (const id of [await newExam(other.offeringId), randomUUID(), 'x']) {
      expect(await redirectOf(() => asTeacher(id))).toBe('/403')
    }
    await logInAs('STUDENT')
    expect(await redirectOf(() => asTeacher(exam))).toBe('/403')
    expect(await redirectOf(() => asAdmin(exam))).toBe('/403')
    clearCookies()
    expect(await redirectOf(() => asTeacher(exam))).toBe('/login')
  })
})

describe('the preview of admin', () => {
  itIsOnlyForAdmins(() => asAdmin(exam))
})
