import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { searchQuestionsAction } from '@/app/actions/question-bank'
import BanksPage from '@/app/admin/question-bank/page'
import BankPage from '@/app/admin/question-bank/[subjectId]/page'
import QuestionPage from '@/app/admin/question-bank/[subjectId]/questions/[id]/page'
import { db } from '@/lib/db'
import { formatDateTime, messages } from '@/lib/i18n'
import { content, newExam, newQuestion, newVersion, publish, putIn, school, T, type School } from '../exams/world'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { formData } from '../setup/people'

const texts = messages.questionBank
const list = async () => renderToStaticMarkup(await BanksPage())
const run = (subjectId: string, query: Record<string, string> = {}) => () =>
  BankPage({ params: Promise.resolve({ subjectId }), searchParams: Promise.resolve(query) })
const open = async (subjectId: string, query?: Record<string, string>) => renderToStaticMarkup(await run(subjectId, query)())
const card = (html: string, text: string) => html.split('<article').find((part) => part.includes(text))!
const notFound = { digest: expect.stringContaining('404') }

let s: School
let empty: School

beforeAll(async () => {
  s = await school(0)
  empty = await school(0)
  await newQuestion(s, content('سؤال سهل ظاهر', { difficulty: 'EASY', correct: 2 }), { createdAt: T('09-02T08:00') })
  const hidden = content('سؤال مخفي هنا', { difficulty: 'HARD' })
  await newQuestion(s, hidden, { hiddenAt: T('09-03T08:00'), createdAt: T('09-03T08:00') })
  const used = await newQuestion(s, content('سؤال مستخدم', { difficulty: 'HARD' }), { createdAt: T('09-04T08:00') })
  const exam = await newExam(s.offeringId, { name: 'امتحان الوحدة الأولى' })
  await putIn(exam, used)
  await publish(exam)
})

beforeEach(async () => {
  clearCookies()
  await logInAs('ADMIN')
})

describe('the list of the banks', () => {
  itIsOnlyForAdmins(() => BanksPage())

  it('has every subject with its visible questions per difficulty, also a stopped one (2.2)', async () => {
    await db.subject.update({ where: { id: empty.subjectId }, data: { stoppedAt: T('09-01T08:00') } })
    const html = await list()
    const rows = html.split('<li').filter((part) => part.includes('/admin/question-bank/'))
    const of = (id: string) => rows.find((row) => row.includes(id))!
    expect(rows).toHaveLength(await db.subject.count())
    for (const [level, count] of [['EASY', 1], ['MEDIUM', 0], ['HARD', 1]] as const) {
      expect(of(s.subjectId)).toContain(`${texts.difficulty[level]}: <bdi>${count}</bdi>`)
    }
    expect(of(empty.subjectId)).toContain(messages.academics.pages.stopped)
  })
})

describe('the bank of a subject', () => {
  itIsOnlyForAdmins(() => run(s.subjectId)())

  it('shows each question with its options, correct answer, difficulty, "hidden" and "used" (2.4, 2.7)', async () => {
    const html = await open(s.subjectId)
    expect(html.indexOf('سؤال مستخدم')).toBeLessThan(html.indexOf('سؤال سهل ظاهر')) // Newest first
    const plain = card(html, 'سؤال سهل ظاهر')
    for (const option of ['أول', 'ثان', 'ثالث', 'رابع']) expect(plain).toContain(`${option} سؤال سهل ظاهر`)
    expect(plain).toContain(texts.difficulty.EASY)
    expect(plain).not.toContain(texts.used)
    expect(plain).not.toContain(`>${texts.hidden}<`)
    // The third option is the correct one
    const correct = plain.split('<li').filter((part) => part.includes(messages.examsNew.correctAnswer))
    expect(correct).toHaveLength(1)
    expect(correct[0]).toContain('ثالث سؤال سهل ظاهر')

    expect(card(html, 'سؤال مخفي هنا')).toContain(`>${texts.hidden}<`)
    const used = card(html, 'سؤال مستخدم')
    for (const part of [texts.used, 'امتحان الوحدة الأولى', messages.exams.type.DEMO, messages.academics.semester.FIRST]) {
      expect(used).toContain(part)
    }
    expect(findSecrets(html)).toEqual([])
  })

  it('searches without putting the words into the address (2.5)', async () => {
    const form = formData({ subjectId: s.subjectId, search: 'سهل', difficulty: 'EASY', hidden: '', used: '' })
    const url = await redirectOf(() => searchQuestionsAction(form))
    expect(url).toBe(`/admin/question-bank/${s.subjectId}?difficulty=EASY`)
    const html = await open(s.subjectId, { difficulty: 'EASY' })
    expect(html).toContain('سؤال سهل ظاهر')
    expect(html).not.toContain('سؤال مستخدم')
    expect(html).toContain('value="سهل"')
  })

  it('counts unknown values in the address as "all" (2.6)', async () => {
    const html = await open(s.subjectId, { difficulty: 'x', hidden: 'maybe', used: '1', page: '-3', search: 'سهل' })
    expect(html.split('<article')).toHaveLength(4)
  })

  it('says that nothing was found, or that the bank is empty (2.8)', async () => {
    const found = await open(s.subjectId, { difficulty: 'MEDIUM' })
    expect(found).toContain(texts.nothingFound)
    expect(found).not.toContain(texts.empty)
    const none = await open(empty.subjectId, { difficulty: 'MEDIUM' })
    expect(none).toContain(texts.empty)
    expect(none).not.toContain(texts.nothingFound)
  })

  it('shows 20 questions per page and keeps the filters in the page links', async () => {
    const full = await school(0)
    for (let i = 0; i < 21; i++) await newQuestion(full)
    const html = await open(full.subjectId, { hidden: 'no' })
    expect(html.split('<article')).toHaveLength(21)
    expect(html).toContain(`/admin/question-bank/${full.subjectId}?hidden=no&amp;page=2`)
  })

  it.each(['x', randomUUID()])('shows "not found" for %s (13.7)', async (id) => {
    await expect(open(id)).rejects.toMatchObject(notFound)
  })
})

describe('the page of a question', () => {
  const show = (subjectId: string, id: string) => () => QuestionPage({ params: Promise.resolve({ subjectId, id }) })
  let question: string
  let exam: string

  beforeAll(async () => {
    question = await newQuestion(s, content('سؤال بنسخ'))
    exam = await newExam(s.offeringId, { name: 'امتحان النسخ' })
    await putIn(exam, question)
    await db.user.update({ where: { id: s.admin }, data: { fullName: 'مدير الحافظ' } })
    await newVersion(s, question, content('سؤال بنسخة ثانية'))
    await newVersion(s, question, content('تصحيح للامتحان فقط'), exam)
  })

  itIsOnlyForAdmins(() => show(s.subjectId, question)())

  it('has every version with the person and the time, and the exams with the question (4.2)', async () => {
    const html = renderToStaticMarkup(await show(s.subjectId, question)())
    const versions = html.split('<details').slice(1)
    expect(versions).toHaveLength(3)
    for (const part of ['مدير الحافظ', formatDateTime(T('09-01T08:00')), 'تصحيح للامتحان فقط', messages.examsNew.onlyInExam]) {
      expect(versions[0]).toContain(part)
    }
    expect(versions[1]).not.toContain(messages.examsNew.onlyInExam)
    expect(versions[2]).toContain('سؤال بنسخ')
    expect(html).toContain(`href="/admin/exams/${exam}"`)
    expect(findSecrets(html)).toEqual([])
  })

  it('shows "not found" for a wrong ID, and for a question of another subject (13.7)', async () => {
    for (const [subjectId, id] of [
      [empty.subjectId, question], [s.subjectId, randomUUID()], [s.subjectId, 'x'], ['x', question],
    ]) {
      await expect(show(subjectId, id)()).rejects.toMatchObject(notFound)
    }
  })
})
