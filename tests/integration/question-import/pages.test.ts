import { clearCookies } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import UploadPage from '@/app/admin/question-bank/[subjectId]/import/page'
import PreviewPage from '@/app/admin/question-bank/[subjectId]/import/[previewId]/page'
import ImportsPage from '@/app/admin/question-bank/[subjectId]/imports/page'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { importQuestions, prepareImport } from '@/lib/question-import'
import { school, type School } from '../exams/world'
import { lines, makeDocx, Q } from '../../unit/question-import/make-docx'
import { bankUnchanged } from '../question-bank/bank'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'

// The forms need the router of a real page
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ push: () => {} }),
}))

const labels = messages.questionImportNew
const notFound = { digest: expect.stringContaining('404') }
const upload = (subjectId: string) => () => UploadPage({ params: Promise.resolve({ subjectId }) })

let s: School
let subjectName: string

beforeAll(async () => {
  s = await school(0)
  subjectName = (await db.subject.findUniqueOrThrow({ where: { id: s.subjectId } })).name
})

beforeEach(async () => {
  clearCookies()
  await logInAs('ADMIN')
})

describe('the upload page', () => {
  itIsOnlyForAdmins(() => upload(s.subjectId)())

  it('shows the format of 5.1, one file field and the subject (6.1)', async () => {
    const html = renderToStaticMarkup(await upload(s.subjectId)())
    for (const line of labels.example.split('\n')) expect(html).toContain(line)
    expect(html.match(/type="file"/g)).toHaveLength(1)
    expect(html).toContain('accept=".docx"')
    expect(html).toContain(subjectName)
  })

  it.each(['x', randomUUID()])('shows "not found" for %s', async (id) => {
    await expect(upload(id)()).rejects.toMatchObject(notFound)
  })
})

const texts = messages.questionImport
const block = (i: number) => `سؤال الملف ${i}؟\nأ) أول ${i}\nب) ثان ${i}\nج) ثالث ${i}\nد) رابع ${i}\nالإجابة: ب`
/** 22 good questions, a title that belongs to none, and one without an answer */
const file = () => {
  const good = Array.from({ length: 22 }, (_, i) => block(i + 1))
  good.splice(1, 0, 'عنوان بين الأسئلة')
  return makeDocx(lines([...good, 'سؤال بلا إجابة؟\nأ) ١\nب) ٢\nج) ٣\nد) ٤'].join('\n\n')))
}

async function preview(adminId: string, data = file()) {
  const made = await prepareImport({ id: adminId }, { subjectId: s.subjectId, fileName: 'أسئلة.docx', file: data }, new Date())
  if (!made.success) throw new Error('no preview')
  return made.data.previewId
}
const show = (subjectId: string, previewId: string, query: Record<string, string> = {}) => () =>
  PreviewPage({ params: Promise.resolve({ subjectId, previewId }), searchParams: Promise.resolve(query) })

describe('the preview page', () => {
  let admin: string
  let id: string
  beforeEach(async () => {
    admin = (await logInAs('ADMIN')).id
    id = await preview(admin)
  })
  const open = async (query?: Record<string, string>) => renderToStaticMarkup(await show(s.subjectId, id, query)())

  itIsOnlyForAdmins(() => show(s.subjectId, id)())

  it('shows 20 questions per page in the order of the file, with the other text between them (6.4, 5.10)', async () => {
    const html = await open()
    expect(html.split('<article')).toHaveLength(21)
    expect(html).toContain(subjectName)
    expect(html.indexOf('سؤال الملف 1؟')).toBeLessThan(html.indexOf('عنوان بين الأسئلة'))
    expect(html.indexOf('عنوان بين الأسئلة')).toBeLessThan(html.indexOf('سؤال الملف 2؟'))
    expect(html).toContain(texts.otherText)
    expect(html).not.toContain('سؤال الملف 21؟')
    const second = await open({ page: '2' })
    for (const text of ['سؤال الملف 21؟', fillText(labels.number, { number: 23 }), texts.problem.noAnswer]) {
      expect(second).toContain(text)
    }
  })

  it('has the totals and filters them (6.5, 6.8)', async () => {
    const html = await open({ filter: 'errors' })
    expect(html).toContain(fillText(texts.totals, { valid: 22, errors: 1, duplicates: 0, notes: 1 }))
    expect(html).toContain(texts.fixInWord)
    expect(html.split('<article')).toHaveLength(2)
    expect(html).not.toContain('type="checkbox"')
  })

  it('changes nothing in the bank by opening and leaving (6.12, 15.4)', async () => {
    await bankUnchanged(() => open())
  })

  it('says after an import that all questions are in the bank, and when the file was imported (6.10)', async () => {
    const one = makeDocx(lines(Q))
    const first = await preview(admin, one)
    const ctx = { actor: { id: admin, role: 'ADMIN' as const }, ipAddress: null, clock: () => new Date() }
    expect((await importQuestions(ctx, { previewId: first, changed: [] })).success).toBe(true)
    const again = await preview(admin, one)
    const html = renderToStaticMarkup(await show(s.subjectId, again)())
    expect(html).toContain(texts.allInBank)
    expect(html).toContain(texts.sameFile.split('{')[0])
    expect(html).not.toContain(texts.action.confirm)
  })

  it('is "not found" for another admin, another subject and a wrong ID', async () => {
    const other = await school(0)
    for (const page of [show(other.subjectId, id), show(s.subjectId, randomUUID()), show(s.subjectId, 'x')]) {
      await expect(page()).rejects.toMatchObject(notFound)
    }
    await logInAs('ADMIN')
    await expect(show(s.subjectId, id)()).rejects.toMatchObject(notFound)
  })
})

describe('the list of imports', () => {
  const list = (subjectId: string) => () => ImportsPage({ params: Promise.resolve({ subjectId }) })

  itIsOnlyForAdmins(() => list(s.subjectId)())

  it('has file name, admin and number of questions, with a button to hide them (6.13)', async () => {
    const other = await school(0)
    const admin = await logInAs('ADMIN')
    const made = await prepareImport({ id: admin.id }, { subjectId: other.subjectId, fileName: 'ملف القائمة.docx', file: file() }, new Date())
    if (!made.success) throw new Error('no preview')
    const ctx = { actor: { id: admin.id, role: 'ADMIN' as const }, ipAddress: null, clock: () => new Date() }
    await importQuestions(ctx, { previewId: made.data.previewId, changed: [] })
    const html = renderToStaticMarkup(await list(other.subjectId)())
    for (const text of ['ملف القائمة.docx', '>22<', fillText(labels.visible, { count: 22 }), texts.action.hide]) {
      expect(html).toContain(text)
    }
  })

  it.each(['x', randomUUID()])('shows "not found" for %s', async (id) => {
    await expect(list(id)()).rejects.toMatchObject(notFound)
  })
})
