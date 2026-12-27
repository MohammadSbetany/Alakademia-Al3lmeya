import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ClassPage from '@/app/student/classes/[id]/page'
import SubjectsPage from '@/app/student/subjects/page'
import OfferingPage from '@/app/teacher/offerings/[id]/page'
import OfferingsPage from '@/app/teacher/offerings/page'
import { bookPlaces, type Place } from '@/lib/books/access'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { klass, member, subject, year, type TestClass } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { newEdition, teach } from './world'

// Students get their places with task 39. Until then this test gives them some, to check their pages
vi.mock('@/lib/books/access', async (actual) => {
  const real = await actual<typeof import('@/lib/books/access')>()
  return { ...real, bookPlaces: vi.fn(real.bookPlaces) }
})

const texts = messages.books
let own: TestClass
let yearId: string
const edition: Record<string, string> = {}

beforeEach(clearCookies)
beforeAll(async () => {
  yearId = await year(2026) // The year of now, so the subjects are current
  own = await klass(yearId, 1, ['فقه@1', 'سيرة@1', 'تفسير@1'])
  const first = await newEdition(await subject('فقه'))
  const later = await newEdition(await subject('فقه'), { startYearId: await year(2030) })
  const hidden = await newEdition(await subject('تفسير'), { hiddenAt: new Date() })
  Object.assign(edition, { first: first.id, later: later.id, hidden: hidden.id })
})

const offering = (name: string) => async () =>
  renderToStaticMarkup(await OfferingPage({
    params: Promise.resolve({ id: own.o[`${name}@1`] }), searchParams: Promise.resolve({}),
  }))
const list = async () => renderToStaticMarkup(await OfferingsPage({ searchParams: Promise.resolve({}) }))

describe('the pages of a teacher', () => {
  let teacher: string

  async function logInAsTheTeacher() {
    if (teacher) return logIn(teacher)
    teacher = (await logInAs('TEACHER')).id
    for (const id of own.all) await teach(teacher, id)
  }

  it('link each offering to the edition of its year', async () => {
    await logInAsTheTeacher()
    for (const page of [await list(), await offering('فقه')()]) {
      expect(page).toContain(`href="/books/${edition.first}"`)
      expect(page).not.toContain(edition.later)
      expect(page).not.toContain(edition.hidden)
    }
  })

  it('say why there is no link: no book, or a hidden edition', async () => {
    await logInAsTheTeacher()
    expect(await offering('سيرة')()).toContain(texts.notUploaded)
    const hidden = await offering('تفسير')()
    expect(hidden).toContain(texts.hidden)
    expect(hidden).not.toContain('href="/books/')
  })
})

describe('the pages of a student', () => {
  let student: string
  const pages = [
    async () => renderToStaticMarkup(await ClassPage({ params: Promise.resolve({ id: own.id }) })),
    async () => renderToStaticMarkup(await SubjectsPage()),
  ]
  beforeAll(async () => {
    clearCookies()
    student = (await logInAs('STUDENT')).id
    await member(student, own, own.all, '2026-09-01')
  })

  it('show nothing about a book that the student may not read', async () => {
    vi.mocked(bookPlaces).mockResolvedValue([])
    await logIn(student)
    for (const page of pages) {
      const html = await page()
      expect(html).toContain('فقه')
      for (const text of ['href="/books/', '/api/books/', texts.notUploaded, texts.hidden]) expect(html).not.toContain(text)
    }
  })

  it('link each subject of the places of the student', async () => {
    const { startDate } = await db.academicYear.findUniqueOrThrow({ where: { id: yearId } })
    const places: Place[] = [{
      subjectId: await subject('فقه'), yearStart: startDate.toISOString().slice(0, 10) as Place['yearStart'],
      classId: own.id,
    }]
    vi.mocked(bookPlaces).mockResolvedValue(places)
    await logIn(student)
    for (const page of pages) {
      const html = await page()
      expect(html).toContain(`href="/books/${edition.first}"`)
      expect(html.match(/href="\/books\//g)).toHaveLength(1)
    }
  })
})
