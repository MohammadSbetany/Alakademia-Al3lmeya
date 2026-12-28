import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminExamPage from '@/app/admin/exams/[id]/page'
import TeacherExamPage from '@/app/teacher/exams/[id]/page'
import { db } from '@/lib/db'
import { fillText, formatDate, formatTime, messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import {
  content, newExam, newQuestion, newRequest, newVersion, publish, published, putIn, school, starts, T, type School,
} from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

const texts = messages.exams
const labels = messages.examsNew
const props = (id: string) => ({ params: Promise.resolve({ id }) })
const asAdmin = async (id: string) => renderToStaticMarkup(await AdminExamPage(props(id)))
const asTeacher = async (id: string) => renderToStaticMarkup(await TeacherExamPage(props(id)))
const has = (html: string, button: string) => new RegExp(`<button[^>]*>${button}</button>`).test(html)
const notFound = { digest: expect.stringContaining('404') }
/** The exam of November 10, but far in the future, so it is not released */
const LATER = { startsAt: new Date('2090-11-10T09:00:00Z'), endsAt: new Date('2090-11-10T12:00:00Z') }

let s: School
let other: School

beforeAll(async () => {
  s = await school(1)
  other = await school(0)
  await published(s, 2)
  await publish(s.midterm, LATER)
})

beforeEach(clearCookies)

describe('the exam page of admin', () => {
  beforeEach(async () => {
    await logInAs('ADMIN')
  })
  itIsOnlyForAdmins(() => asAdmin(s.midterm))

  it('shows the date and the time as two fields, in Hebron time (9.1)', async () => {
    const html = await asAdmin(s.midterm)
    for (const value of ['2090-11-10', '11:00', '14:00', '60']) expect(html).toContain(`value="${value}"`)
    expect(html).toContain(texts.state.PUBLISHED)
    const releaseAt = new Date(LATER.endsAt.getTime() + 24 * 3_600_000)
    expect(html).toContain(fillText(texts.releaseAt, { date: formatDate(releaseAt), time: formatTime(releaseAt) }))
    expect(has(html, texts.action.unpublish)).toBe(true)
    expect(has(html, texts.action.cancel)).toBe(true)
    expect(has(html, texts.action.publish)).toBe(false)
    expect(has(html, texts.action.undo)).toBe(false)
    expect(findSecrets(html)).toEqual([])
  })

  it('says that the results wait for requests (12.4)', async () => {
    const id = await newExam(s.offeringId, { type: 'ADDITIONAL', percentage: 10 })
    await publish(id, LATER)
    await newRequest(s, s.students[0], id)
    expect(await asAdmin(id)).toContain(fillText(texts.releaseWaits, { count: 1 }))
  })

  it('has the questions first in a draft, and the students first after the publishing', async () => {
    const isFirst = (html: string) => html.indexOf('/questions/add') < html.indexOf(messages.examAttempts.title)
    expect(isFirst(await asAdmin(await newExam(s.offeringId, { name: 'مسودة هنا' })))).toBe(true)
    expect(isFirst(await asAdmin(s.midterm))).toBe(false)
  })

  it('shows a cancelled exam without forms, and offers to restore it', async () => {
    const id = await newExam(s.offeringId, { name: 'ملغى هنا', cancelledAt: T('11-02T09:00') })
    const html = await asAdmin(id)
    expect(html).toContain(texts.state.CANCELLED)
    expect(has(html, messages.ui.save)).toBe(false)
    expect(has(html, texts.action.undo)).toBe(true)
    expect(has(html, texts.action.cancel)).toBe(false)
  })

  it('has no page for a wrong ID (13.7)', async () => {
    for (const id of [randomUUID(), 'x']) await expect(asAdmin(id)).rejects.toMatchObject(notFound)
  })
})

describe('the exam page of a teacher', () => {
  beforeEach(() => logIn(s.teacher))

  it('shows the dates of an official exam as text (9.2)', async () => {
    const html = await asTeacher(s.midterm)
    expect(html).not.toContain('type="date"')
    expect(html).toContain(`${labels.start}: `)
    expect(html).toContain('type="checkbox"') // The rest can be changed
    expect(has(html, texts.action.unpublish)).toBe(true)
    expect(has(html, texts.action.cancel)).toBe(false)
  })

  it('has the dates of a demo exam, and can cancel it', async () => {
    const html = await asTeacher(await newExam(s.offeringId))
    expect(html).toContain('type="date"')
    expect(has(html, texts.action.publish)).toBe(true)
    expect(has(html, texts.action.cancel)).toBe(true)
  })

  it('only shows an exam that a student has started (10.1)', async () => {
    const started = await newExam(s.offeringId)
    await starts(started, s.students[0])
    const html = await asTeacher(started)
    expect(html).toContain(labels.started)
    expect(has(html, messages.ui.save)).toBe(false)
    for (const action of [texts.action.publish, texts.action.unpublish, texts.action.cancel]) expect(has(html, action)).toBe(false)
  })

  it('gives the same answer for a wrong ID and for an exam of another teacher', async () => {
    for (const id of [other.midterm, randomUUID(), 'x']) expect(await redirectOf(() => asTeacher(id))).toBe('/403')
    await db.teacherAssignment.updateMany({ where: { teacherId: s.teacher }, data: { endedOn: new Date('2026-10-01'), endedById: s.admin } })
    expect(await redirectOf(() => asTeacher(s.midterm))).toBe('/403')
    await db.teacherAssignment.updateMany({ where: { teacherId: s.teacher }, data: { endedOn: null, endedById: null } })
  })

  it('is only for teachers', async () => {
    for (const role of ['ADMIN', 'STUDENT'] as const) {
      await logInAs(role)
      expect(await redirectOf(() => asTeacher(s.midterm))).toBe('/403')
    }
    clearCookies()
    expect(await redirectOf(() => asTeacher(s.midterm))).toBe('/login')
  })
})

describe('the questions of the exam page', () => {
  let exam: string
  let questions: string[]
  beforeAll(async () => {
    exam = await newExam(s.offeringId, { name: 'أسئلة' })
    questions = [
      await newQuestion(s, content('سؤال مخفي', { correct: 2 }), { hiddenAt: T('09-02T08:00') }),
      await newQuestion(s, content('سؤال تغيّر')),
      await newQuestion(s, content('سؤال محذوف')),
    ]
    await putIn(exam, questions[0], { points: '2.5' })
    await putIn(exam, questions[1])
    await putIn(exam, questions[2], { state: 'REMOVED' })
    await putIn(s.final, questions[0])
    await newVersion(s, questions[1], content('النص الجديد'))
  })
  const cardOf = (html: string, text: string) => html.split('<article').find((part) => part.includes(text))!

  it('has the correct answer as words, the count, the total and the signs (8.8, 8.9, 2.7)', async () => {
    await logIn(s.teacher)
    const html = await asTeacher(exam)
    expect(html).toContain(fillText(messages.questionBankNew.count, { count: 2 }))
    expect(html).toContain(fillText(labels.totalPoints, { points: '3.5' }))
    const hidden = cardOf(html, 'سؤال مخفي')
    const correct = hidden.split('<li').filter((part) => part.includes(labels.correctAnswer))
    expect(correct).toHaveLength(1)
    expect(correct[0]).toContain('ثالث سؤال مخفي')
    expect(hidden).toContain(messages.questionBank.hiddenInBank)
    expect(hidden).toContain(messages.questionBank.used)
    expect(hidden).toContain(texts.type.FINAL)
    expect(cardOf(html, 'سؤال تغيّر')).toContain(texts.changedInBank)
    expect(html).not.toContain('النص الجديد')
    expect(html).not.toContain('سؤال محذوف') // Only admin gets removed questions
    expect(has(cardOf(html, 'سؤال تغيّر'), texts.action.refreshQuestion)).toBe(true)
  })

  it('shows admin the removed question with "undo" (10.5)', async () => {
    await logInAs('ADMIN')
    const card = cardOf(await asAdmin(exam), 'سؤال محذوف')
    expect(card).toContain(labels.removed)
    expect(has(card, texts.action.undo)).toBe(true)
  })

  it('has no buttons for a teacher after a start (10.1)', async () => {
    await starts(exam, s.students[0])
    await logIn(s.teacher)
    const html = await asTeacher(exam)
    expect(html.split('<article')).toHaveLength(3)
    for (const part of html.split('<article').slice(1)) expect(part).not.toContain('<button')
    expect(html).not.toContain(texts.changedInBank) // A started exam has no newer version to take
  })
})

it('has the form of the questions before the exam for admin, and their text for a teacher (16.1)', async () => {
  const exam = await newExam(s.offeringId, { name: 'شروط' })
  await db.examIntroQuestion.create({
    data: {
      examId: exam, seriesId: randomUUID(), position: 1, type: 'OPEN', text: 'ما اسمك؟', boxes: [], required: true,
      createdAt: T('09-01T08:00'),
    },
  })
  await logIn(s.teacher)
  const shown = await asTeacher(exam)
  expect(shown).toContain('ما اسمك؟')
  expect(shown).not.toContain(messages.examsNew.addIntro)
  await logInAs('ADMIN')
  expect(has(await asAdmin(exam), messages.examsNew.addIntro)).toBe(true)
})
