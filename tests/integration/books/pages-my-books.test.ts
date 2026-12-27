import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import MyBooksPage from '@/app/books/page'
import StudentDashboardPage from '@/app/student/dashboard/page'
import TeacherDashboardPage from '@/app/teacher/dashboard/page'
import { fileAccess, myBooks, studentBooks } from '@/lib/books'
import { db } from '@/lib/db'
import { fillText, messages } from '@/lib/i18n'
import { klass, member, subject, user, year, type TestClass } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { newEdition, newFile, readable, replaceFile, teach, type TestEdition } from './world'

// The page loads itself again when the back button brings an old one (FreshOnReturn)
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {} }),
}))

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

describe('the books of a student', () => {
  const classes: Record<string, TestClass> = {}
  const editions: Record<string, TestEdition> = {}
  let student: string
  let classmate: string

  beforeAll(async () => {
    const [y2050, y2051, y2052] = [await year(2050), await year(2051), await year(2052)]
    // In both semesters of the failed class: صرف
    classes.failed = await klass(y2050, 1, ['صرف@1', 'صرف@2', 'عقيدة@1'])
    classes.repeated = await klass(y2051, 1, ['صرف@1', 'نحو@1'])
    classes.left = await klass(y2051, 2, ['حديث@1', 'بلاغة@1'])
    classes.single = await klass(y2050, 3, ['حديث@1', 'منطق@1'])
    classes.empty = await klass(y2052, 1, [])
    classes.mistake = await klass(y2052, 4, ['تاريخ@1'])
    classes.foreign = await klass(y2052, 4, ['أدب@1'])
    editions.sarf = await newEdition(await subject('صرف'), { title: 'شذا العرف' })
    editions.sarf2051 = await newEdition(await subject('صرف'), { startYearId: y2051 })
    editions.sarf2052 = await newEdition(await subject('صرف'), { startYearId: y2052 })
    editions.nahw = await newEdition(await subject('نحو'), { hiddenAt: new Date() })
    for (const [key, name] of [['hadith', 'حديث'], ['mantiq', 'منطق'], ['tarikh', 'تاريخ'], ['adab', 'أدب'], ['balagha', 'بلاغة']]) {
      editions[key] = await newEdition(await subject(name))
    }
    editions.balagha.fileId = await replaceFile(editions.balagha.id)

    student = await user('STUDENT')
    const join = (c: TestClass, day: string, options = {}) => member(student, c, c.all, day, options)
    const mark = async (id: string, field: 'result' | 'mistake') => {
      const { id: actionId } = await db.studentAction.create({ data: { studentId: student, createdAt: new Date() } })
      const data = field === 'mistake'
        ? { mistakeActionId: actionId }
        : { result: 'STAYED' as const, resultAt: new Date(), resultActionId: actionId }
      await db.classMembership.update({ where: { id }, data })
    }
    await mark((await join(classes.failed, '2050-09-01')).id, 'result')
    // Older than the class that the student left, but current, so it comes first
    await member(student, classes.single, [classes.single.o['حديث@1']], '2050-09-02', { kind: 'SUBJECT_ONLY' })
    await join(classes.left, '2051-09-01', { leftOn: '2051-10-01' })
    await mark((await join(classes.mistake, '2052-09-01')).id, 'mistake')
    await join(classes.repeated, '2051-10-02')
    await member(student, classes.empty, [], '2052-09-03', { kind: 'SUBJECT_ONLY' })

    classmate = await user('STUDENT', 'زميل')
    await member(classmate, classes.foreign, classes.foreign.all, '2052-09-01')
    await member(classmate, classes.repeated, classes.repeated.all, '2051-09-01', { leftOn: '2051-12-01' })
  })

  const reader = () => ({ id: student, role: 'STUDENT' as const })

  it('are grouped by class: current ones first, then the newest year, each with its label', async () => {
    const list = await studentBooks(reader())
    expect(list.map((c) => [c.name, c.studyYear, c.year, c.label, c.books.map((b) => [b.subject, b.state])])).toEqual([
      [classes.repeated.name, 1, '2051-2052', 'CURRENT', [['صرف', 'ready'], ['نحو', 'hidden']]],
      [classes.single.name, 3, '2050-2051', 'CURRENT', [['حديث', 'ready']]],
      [classes.left.name, 2, '2051-2052', 'LEFT', [['بلاغة', 'ready'], ['حديث', 'ready']]],
      [classes.failed.name, 1, '2050-2051', 'STAYED', [['صرف', 'ready'], ['عقيدة', 'missing']]],
    ])
  })

  it('are on the page with names, years, labels, buttons and texts, and nothing of other classes or students', async () => {
    await logIn(student)
    const page = await html()
    const { status, studyYear } = messages.academics
    const shown = [classes.repeated, classes.single, classes.left, classes.failed].map((c) => page.indexOf(`>${c.name}<`))
    expect(shown.every((at) => at > 0)).toBe(true)
    expect(shown).toEqual(shown.toSorted((a, b) => a - b))
    for (const text of [status.CURRENT, status.LEFT, status.STAYED, studyYear[3], '2050-2051', '2051-2052', 'شذا العرف',
      texts.notUploaded, texts.hidden, `href="/books/${editions.sarf.id}"`, `href="/books/${editions.sarf2051.id}"`,
      `href="/api/books/files/${editions.balagha.fileId}/download"`]) {
      expect(page).toContain(text)
    }
    const others = [
      classes.mistake.name, classes.foreign.name, classes.empty.name, 'تاريخ', 'أدب', 'منطق', '2052-2053', 'زميل', texts.empty,
      ...['nahw', 'mantiq', 'tarikh', 'adab', 'sarf2052'].flatMap((key) => [editions[key].id, editions[key].fileId]),
    ]
    for (const text of others) expect(page).not.toContain(text)
    expect(page.match(/href="\/books\//g)).toHaveLength(5)
  })

  it('are exactly those that the reader allows', async () => {
    const listed = (await studentBooks(reader())).flatMap((c) => c.books).filter((b) => b.state === 'ready')
    for (const { fileId } of listed) expect(await fileAccess(reader(), fileId)).toMatchObject({ ok: true })
    const readableIds = (await readable(reader(), editions)).map((name) => editions[name].id)
    expect([...new Set(listed.map((b) => b.editionId))].sort()).toEqual(readableIds.sort())
    expect(readableIds).toHaveLength(4)
  })

  it('are only those of the student: a classmate sees the own ones', async () => {
    await logIn(classmate)
    const page = await html()
    for (const text of [classes.foreign.name, classes.repeated.name, 'أدب']) expect(page).toContain(text)
    for (const text of [classes.failed.name, classes.left.name, classes.single.name, 'حديث']) expect(page).not.toContain(text)
  })

  it('are none in a class without subjects, or when the only class was a mistake', async () => {
    for (const mistake of [false, true]) {
      const { id: studentId } = await logInAs('STUDENT')
      const c = mistake ? classes.foreign : classes.empty
      const { id } = await member(studentId, c, c.all, '2052-09-01')
      if (mistake) {
        const { id: mistakeActionId } = await db.studentAction.create({ data: { studentId, createdAt: new Date() } })
        await db.classMembership.update({ where: { id }, data: { mistakeActionId } })
      }
      const page = await html()
      expect(page).toContain(texts.empty)
      expect(page).not.toContain(c.name)
    }
  })
})
