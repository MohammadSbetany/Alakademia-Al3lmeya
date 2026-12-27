import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import FilePage from '@/app/admin/books/files/[fileId]/page'
import BookPage from '@/app/books/[editionId]/page'
import { BookReader } from '@/components/books/BookReader'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { user, year } from '../academics/world'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { logInAsTeacherOf, newBook, newUpload, replaceFile } from './world'

// The navigation needs a request of Next.js
vi.mock('@/components/layout/Navigation', () => ({ Navigation: () => null }))

let yearId: string
beforeAll(async () => {
  yearId = await year(2030)
})
beforeEach(clearCookies)

const open = (editionId: string) => BookPage({ params: Promise.resolve({ editionId }) })
const openFile = (fileId: string) => FilePage({ params: Promise.resolve({ fileId }) })

/** What the page gives to the reader in the browser: everything of it that the browser gets */
function readerProps(node: ReactNode): Record<string, unknown> | null {
  if (Array.isArray(node)) return node.map(readerProps).find(Boolean) ?? null
  if (!isValidElement<Record<string, unknown>>(node)) return null
  return node.type === BookReader ? node.props : readerProps(node.props.children as ReactNode)
}

const save = (userId: string, editionId: string, page: number) =>
  db.readingPosition.create({ data: { userId, editionId, page } })

describe('the reader page', () => {
  it('gives the teacher only the file, the number of pages, the title and the start page', async () => {
    const book = await newBook(yearId)
    const teacher = await logInAsTeacherOf(book)
    await save(await user('STUDENT'), book.id, 3)
    expect(readerProps(await open(book.id))).toEqual({
      editionId: book.id, fileId: book.fileId, pageCount: 3, startPage: 1,
      title: messages.books.defaultTitle.replace('{subject}', book.name),
    })
    await save(teacher.id, book.id, 2)
    expect(readerProps(await open(book.id))?.startPage).toBe(2)
  })

  it('opens the last page when the new file is shorter than the saved page', async () => {
    const book = await newBook(yearId, { title: 'اسم' })
    const teacher = await logInAsTeacherOf(book)
    await save(teacher.id, book.id, 3)
    const fileId = await replaceFile(book.id, { pageCount: 2 })
    expect(readerProps(await open(book.id))).toMatchObject({ fileId, pageCount: 2, startPage: 2, title: 'اسم' })
  })

  it('answers the same for a book of others, an unknown ID and no ID', async () => {
    const book = await newBook(yearId)
    await logInAs('TEACHER')
    for (const id of [book.id, randomUUID(), 'x', book.fileId]) expect(await redirectOf(() => open(id))).toBe('/403')
    await logInAs('STUDENT')
    expect(await redirectOf(() => open(book.id))).toBe('/403')
  })

  it('shows only the text of a hidden edition, but admin reads it', async () => {
    const book = await newBook(yearId, { hiddenAt: new Date() })
    await logInAsTeacherOf(book)
    const page = await open(book.id)
    expect(readerProps(page)).toBeNull()
    const html = renderToStaticMarkup(page)
    expect(html).toContain(messages.books.hidden)
    expect(html).not.toContain(book.fileId)
    await logInAs('ADMIN')
    expect(readerProps(await open(book.id))).toMatchObject({ fileId: book.fileId })
  })

  it('sends a visitor to the login', async () => {
    const book = await newBook(yearId)
    expect(await redirectOf(() => open(book.id))).toBe('/login')
  })
})

describe('the page of one file', () => {
  itIsOnlyForAdmins(() => openFile(randomUUID()))

  it('shows admin an older file and a checked upload, without a place to save the page', async () => {
    const book = await newBook(yearId)
    await replaceFile(book.id)
    const upload = await newUpload(book.subjectId, { pageCount: 4, pagesReady: 4 })
    await logInAs('ADMIN')
    for (const [fileId, pageCount] of [[book.fileId, 3], [upload.id, 4]] as const) {
      const props = readerProps(await openFile(fileId))
      expect(props).toEqual({ fileId, pageCount, startPage: 1, title: expect.any(String) })
    }
  })

  it('refuses an unfinished upload, an unknown ID and no ID', async () => {
    const book = await newBook(yearId)
    const upload = await newUpload(book.subjectId, { pageCount: 4, pagesReady: 1 })
    await logInAs('ADMIN')
    for (const id of [upload.id, randomUUID(), 'x']) expect(await redirectOf(() => openFile(id))).toBe('/403')
  })
})
