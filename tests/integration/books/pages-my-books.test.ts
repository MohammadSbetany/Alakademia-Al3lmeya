import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import MyBooksPage from '@/app/books/page'
import StudentDashboardPage from '@/app/student/dashboard/page'
import TeacherDashboardPage from '@/app/teacher/dashboard/page'
import { myBooks } from '@/lib/books'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { klass, subject, year } from '../academics/world'
import { logInAs } from '../setup/log-in'
import { newEdition, newFile, teach } from './world'

const texts = messages.books
const html = async () => renderToStaticMarkup(await MyBooksPage())

beforeEach(clearCookies)

describe('who may open the page', () => {
  it('refuses an admin and a visitor', async () => {
    await logInAs('ADMIN')
    expect(await redirectOf(MyBooksPage)).toBe('/403')
    clearCookies()
    expect(await redirectOf(MyBooksPage)).toBe('/login')
  })

  it('shows a student the empty text, and a teacher without subjects too', async () => {
    for (const role of ['STUDENT', 'TEACHER'] as const) {
      await logInAs(role)
      expect(await html()).toContain(texts.empty)
    }
  })

  it('is linked from both dashboards', async () => {
    await logInAs('TEACHER')
    expect(renderToStaticMarkup(await TeacherDashboardPage())).toContain('href="/books"')
    await logInAs('STUDENT')
    expect(renderToStaticMarkup(await StudentDashboardPage())).toContain('href="/books"')
  })
})

describe('the books of a teacher', () => {
  let older: string
  let newer: string
  const file: Record<string, string> = {}
  const offering: Record<string, string> = {}

  beforeAll(async () => {
    older = await year(2030)
    newer = await year(2031)
    // فقه: a book with a title, taught in both semesters of 2030 and again in 2031. سيرة: no book. تفسير: hidden
    const first = await klass(older, 1, ['فقه@1', 'فقه@2', 'سيرة@1'])
    const second = await klass(newer, 2, ['فقه@1', 'تفسير@1'])
    Object.assign(offering, {
      a: first.o['فقه@1'], b: first.o['فقه@2'], c: first.o['سيرة@1'], d: second.o['فقه@1'], e: second.o['تفسير@1'],
    })
    const fiqh = await newEdition(await subject('فقه'), { title: 'المختصر' })
    const later = await newEdition(await subject('فقه'), { startYearId: newer })
    const hidden = await newEdition(await subject('تفسير'), { hiddenAt: new Date() })
    Object.assign(file, { fiqh: fiqh.fileId, later: later.fileId, hidden: hidden.fileId, edition: fiqh.id })
    const big = await newFile(later.id, { sizeBytes: 3 * 1024 * 1024, pageCount: 44 })
    await db.bookEdition.update({ where: { id: later.id }, data: { currentFileId: big.id } })
    file.later = big.id
    await newEdition(await subject('أصول')) // Taught by nobody
  })

  async function logInAsTheTeacher() {
    const teacher = await logInAs('TEACHER')
    await teach(teacher.id, offering.a, true) // Ended: the book stays (6.3)
    for (const id of [offering.b, offering.c, offering.d, offering.e]) await teach(teacher.id, id)
    return teacher
  }

  it('lists each subject once per year, the newest year first, with the edition of that year', async () => {
    const teacher = await logInAsTheTeacher()
    const books = await myBooks(teacher)
    expect(books.map((b) => [b.year, b.subject, b.state, b.state === 'ready' ? b.fileId : null])).toEqual([
      ['2031-2032', 'تفسير', 'hidden', null],
      ['2031-2032', 'فقه', 'ready', file.later],
      ['2030-2031', 'سيرة', 'missing', null],
      ['2030-2031', 'فقه', 'ready', file.fiqh],
    ])
  })

  it('shows the buttons, the title and the pages, and the texts where there are none', async () => {
    await logInAsTheTeacher()
    const page = await html()
    for (const text of ['المختصر', texts.notUploaded, texts.hidden, fillText(texts.pageTotal, { count: 44 }),
      fillText(texts.download, { size: 3 }), `href="/books/${file.edition}"`,
      `href="/api/books/files/${file.later}/download"`]) {
      expect(page).toContain(text)
    }
    expect(page).not.toContain('أصول')
    expect(page).not.toContain(file.hidden)
    expect(page).not.toMatch(/ download="|original\.pdf/)
    expect(page.indexOf('2031-2032')).toBeLessThan(page.indexOf('2030-2031'))
  })

  it('shows another teacher nothing of it', async () => {
    await logInAs('TEACHER')
    expect(await html()).toContain(texts.empty)
  })
})
