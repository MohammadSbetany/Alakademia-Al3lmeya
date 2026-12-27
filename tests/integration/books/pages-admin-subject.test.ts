import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import SubjectBookPage from '@/app/admin/books/[subjectId]/page'
import { subjectBook } from '@/lib/book-admin'
import { bookVersion } from '@/lib/books'
import { db } from '@/lib/db'
import { editionsOf } from '@/lib/db/queries/books'
import { messages } from '@/lib/i18n'
import { subject, user, year } from '../academics/world'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { newEdition, newUpload, replaceFile } from './world'

// The components need a router
vi.mock('next/navigation', async (actual) => ({ ...(await actual()), useRouter: () => ({ refresh: vi.fn() }) }))

const texts = messages.books
const open = async (subjectId: string) =>
  renderToStaticMarkup(await SubjectBookPage({ params: Promise.resolve({ subjectId }) }))
const isMissing = (id: string) =>
  expect(open(id)).rejects.toMatchObject({ digest: expect.stringContaining('404') })
/** An upload whose check is complete */
const checked = { contentHash: 'secret-hash', pageCount: 7, pagesReady: 7 }
const HOUR = 60 * 60 * 1000

beforeEach(clearCookies)

describe('who may open the page', () => {
  itIsOnlyForAdmins(() => open('00000000-0000-4000-8000-000000000000'))
})

describe('the book of a subject', () => {
  let id: string
  let first: Awaited<ReturnType<typeof newEdition>>
  let newer: Awaited<ReturnType<typeof newEdition>>
  let secondFile: string
  let waiting: string

  beforeAll(async () => {
    id = await subject('فقه')
    first = await newEdition(id, { title: 'المختصر' })
    newer = await newEdition(id, { startYearId: await year(2031), hiddenAt: new Date() })
    secondFile = await replaceFile(first.id, { originalName: 'second.pdf' })
    const teacher = await user('TEACHER', 'ناشر الملف')
    waiting = (await newUpload(id, { ...checked, originalName: 'waiting.pdf', uploadedById: teacher })).id
    await newUpload(id, { originalName: 'unchecked.pdf', contentHash: 'h', pageCount: 7, pagesReady: 3 })
    await newUpload(id, { ...checked, originalName: 'old.pdf', lastActivityAt: new Date(Date.now() - 25 * HOUR) })
    await newUpload(id, { ...checked, originalName: 'removed.pdf', removedAt: new Date() })
  })

  it('has the editions newest first, their files with the current one first, and the uploads that wait', async () => {
    const book = (await subjectBook(id))!
    expect(book.editions.map((e) => [e.id, e.startYear, e.hidden])).toEqual([
      [newer.id, '2031-2032', true],
      [first.id, null, false],
    ])
    expect(book.editions[1].files.map((file) => file.id)).toEqual([secondFile, first.fileId])
    expect(book.waiting.map((file) => [file.id, file.name, file.pageCount, file.uploadedBy])).toEqual([
      [waiting, 'waiting.pdf', 7, expect.stringMatching(/^ناشر الملف /)],
    ])
    expect(book.version).toBe(bookVersion(await editionsOf(db, [id])))
  })

  it('shows them before anything is published, without any storage key or hash, and changes nothing', async () => {
    await logInAs('ADMIN')
    const before = [await db.bookEdition.findMany(), await db.bookUpload.findMany(), await db.auditLog.count()]
    const html = await open(id)
    for (const text of ['فقه', 'المختصر', 'waiting.pdf', 'second.pdf', texts.admin.waiting, texts.replaceHelp,
      texts.addEditionHelp, `/admin/books/files/${waiting}`, `/api/books/files/${first.fileId}/download`]) {
      expect(html).toContain(text)
    }
    expect(html).not.toMatch(/books\/[0-9a-f-]{36}\/|original\.pdf|secret-hash|unchecked\.pdf|old\.pdf|removed\.pdf/)
    expect([await db.bookEdition.findMany(), await db.bookUpload.findMany(), await db.auditLog.count()]).toEqual(before)
  })

  it('offers only the upload for a subject without a book', async () => {
    await logInAs('ADMIN')
    const html = await open(await subject('تفسير'))
    expect(html).toContain(texts.none)
    expect(html).toContain(texts.upload)
    expect(html).not.toContain(texts.replace)
    expect(html).not.toContain(texts.admin.editions)
  })

  it('answers a wrong ID with "not found"', async () => {
    await logInAs('ADMIN')
    await isMissing('x')
    await isMissing('00000000-0000-4000-8000-000000000000')
    await isMissing(first.id)
  })
})
