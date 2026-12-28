import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { searchQuestionsAction, setHiddenAction } from '@/app/actions/question-bank'
import BanksPage from '@/app/teacher/question-bank/page'
import BankPage from '@/app/teacher/question-bank/[subjectId]/page'
import QuestionPage from '@/app/teacher/question-bank/[subjectId]/questions/[id]/page'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { content, newQuestion, newVersion, school, type School } from '../exams/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { formData } from '../setup/people'

const texts = messages.questionBank
const list = async () => renderToStaticMarkup(await BanksPage())
const bank = (subjectId: string) => () =>
  BankPage({ params: Promise.resolve({ subjectId }), searchParams: Promise.resolve({}) })
const one = (subjectId: string, id: string) => () => QuestionPage({ params: Promise.resolve({ subjectId, id }) })
const open = async (page: () => Promise<React.ReactNode>) => renderToStaticMarkup(await page())
const hideButton = `>${texts.action.hide}</button>`

let s: School
let other: School
/** Added by admin, and by the teacher */
let theirs: string
let own: string
let foreign: string

beforeAll(async () => {
  s = await school(0)
  other = await school(0)
  theirs = await newQuestion(s, content('سؤال أضافه المدير'))
  await newVersion(s, theirs, content('سؤال المدير المعدل'))
  own = await newQuestion({ subjectId: s.subjectId, admin: s.teacher }, content('سؤال أضافه المعلم'))
  foreign = await newQuestion(other, content('سؤال مادة أخرى'))
})

beforeEach(async () => {
  clearCookies()
  await logIn(s.teacher)
})

describe('the banks of a teacher', () => {
  it('lists only the subjects of open assignments (2.3)', async () => {
    const html = await list()
    expect(html).toContain(`/teacher/question-bank/${s.subjectId}`)
    expect(html).not.toContain(other.subjectId)
    expect(html).not.toContain('/admin/')
  })

  it('shows all questions of the bank, without import, versions or who added them', async () => {
    const html = await open(bank(s.subjectId))
    for (const text of ['سؤال المدير المعدل', 'سؤال أضافه المعلم']) expect(html).toContain(text)
    expect(html).not.toContain('سؤال مادة أخرى')
    expect(html).not.toContain(messages.questionImport.action.open)
    const page = await open(one(s.subjectId, theirs))
    expect(page).not.toContain('<details open')
    expect(page).not.toContain(messages.questionBankNew.versions)
    expect(page).not.toContain('سؤال أضافه المدير') // The earlier version
    expect(findSecrets(page)).toEqual([])
  })

  it('offers to hide only own questions (4.5)', async () => {
    expect(await open(one(s.subjectId, own))).toContain(hideButton)
    expect(await open(one(s.subjectId, theirs))).not.toContain(hideButton)
    expect(await setHiddenAction({ id: theirs, hidden: true })).toMatchObject({ error: 'auth.actionForbidden' })
  })

  it('gives the same answer for a foreign and an unknown subject or question (14.3)', async () => {
    const pages = [
      bank(other.subjectId), bank(randomUUID()), bank('x'),
      one(other.subjectId, foreign), one(s.subjectId, foreign), one(s.subjectId, randomUUID()), one(s.subjectId, 'x'),
    ]
    for (const page of pages) expect(await redirectOf(page)).toBe('/403')
  })

  it('keeps the search of a teacher apart, and out of the address', async () => {
    const form = formData({ subjectId: s.subjectId, search: 'المعلم' })
    expect(await redirectOf(() => searchQuestionsAction(form))).toBe(`/teacher/question-bank/${s.subjectId}`)
    const html = await open(bank(s.subjectId))
    expect(html).toContain('سؤال أضافه المعلم')
    expect(html).not.toContain('سؤال المدير المعدل')
  })

  it('refuses at once after the assignment ended (14.4)', async () => {
    const ended = await school(0)
    await logIn(ended.teacher)
    expect(await redirectOf(bank(ended.subjectId))).toBeNull()
    await db.teacherAssignment.updateMany({
      where: { teacherId: ended.teacher }, data: { endedOn: new Date('2026-10-01'), endedById: ended.admin },
    })
    expect(await redirectOf(bank(ended.subjectId))).toBe('/403')
    expect(await list()).toContain(messages.academics.note.noAssignments)
  })

  it.each(['STUDENT', 'ADMIN'] as const)('refuses a %s on every page', async (role) => {
    await logInAs(role)
    for (const page of [() => BanksPage(), bank(s.subjectId), one(s.subjectId, own)]) {
      expect(await redirectOf(page)).toBe('/403')
    }
  })

  it('refuses a visitor on every page', async () => {
    clearCookies()
    for (const page of [() => BanksPage(), bank(s.subjectId), one(s.subjectId, own)]) {
      expect(await redirectOf(page)).toBe('/login')
    }
  })
})
