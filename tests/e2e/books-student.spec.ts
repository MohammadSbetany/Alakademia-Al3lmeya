import { readFileSync } from 'node:fs'
import { expect, type Browser, type Page, type TestInfo } from '@playwright/test'
import { logIn, messages, STUDENT } from './accounts'
import { newReader, newSubject, publish, test, testBook, watch } from './books-setup'
import { db, insertAccount, newPerson } from './db'
import { watchBodies } from './secrets'

// The books of a student on the built site (spec 3, task 43). The webkit and mobile projects are 360 × 640.
// With both drivers: once as it is, and once with E2E_STORAGE=s3

const t = messages.books
const GROUP = 7

test.describe.configure({ timeout: 90_000 })

const position = (page: Page, number: number, count: number) =>
  expect(page.getByText(`صفحة ${number} من ${count}`, { exact: true })).toBeVisible()
/** The page is drawn, not only announced */
const drawn = (page: Page) => expect(page.getByRole('img').locator('canvas')).toBeVisible({ timeout: 20_000 })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const open = (page: Page, address: string) => page.goto(address, { waitUntil: 'domcontentloaded' })
const readLink = (page: Page, subject: string) => page.getByRole('link', { name: `${t.read}: ${subject}`, exact: true })

async function jump(page: Page, number: number) {
  await page.getByLabel(t.goTo).fill(String(number))
  await button(page, t.readerExtra.go).click()
}

/** A published book of 10 pages, and a new student who may read it */
async function prepare(testInfo: TestInfo, number: number) {
  const subject = await newSubject('كتاب طالب')
  const path = testBook(`student-${number}.pdf`, { pages: 10 })
  const edition = await publish(subject.id, path)
  return { subject, path, edition, student: await newReader(testInfo, GROUP, number, subject.id) }
}

/** Another device of the same project */
async function otherBrowser(browser: Browser, testInfo: TestInfo) {
  const { baseURL, viewport, extraHTTPHeaders, ignoreHTTPSErrors } = testInfo.project.use
  const context = await browser.newContext({ baseURL, viewport, extraHTTPHeaders, ignoreHTTPSErrors })
  await watch(context)
  return context
}

test('the first student of the seed reads the sample book', async ({ page }) => {
  await logIn(page, STUDENT)
  await page.getByRole('main').getByRole('link', { name: t.myBooks }).click()
  await readLink(page, 'الفقه (تجريبي)').click()
  await expect(page.getByText(/^صفحة \d+ من 12$/)).toBeVisible()
  await drawn(page)
})

test('"كتبي", read, the last page again in a second browser, download', async ({ page, browser }, testInfo) => {
  const [own, other] = [await prepare(testInfo, 1), await prepare(testInfo, 2)]
  const check = watchBodies(page)
  await logIn(page, own.student)
  await page.getByRole('main').getByRole('link', { name: t.myBooks }).click()
  await expect(page.getByRole('link', { name: new RegExp(`^${t.read}: `) })).toHaveCount(1)
  await readLink(page, own.subject.name).click()
  await position(page, 1, 10)
  await drawn(page)
  await jump(page, 7)
  await position(page, 7, 10)
  const lastPage = () => db.readingPosition.findFirst({ where: { editionId: own.edition.id }, select: { page: true } })
  await expect.poll(lastPage, { timeout: 15_000 }).toEqual({ page: 7 })
  // No file name, no other book and no storage address, in HTML, router data and JSON
  await check(
    [other.subject.name, other.edition.id, other.edition.currentFileId, other.student.fullName, 'student-1.pdf', 'original.pdf'],
    own.subject.name
  )

  const second = await otherBrowser(browser, testInfo)
  try {
    const phone = await second.newPage()
    await logIn(phone, own.student)
    await open(phone, '/books')
    await readLink(phone, own.subject.name).click()
    await position(phone, 7, 10)
    await drawn(phone)

    await open(phone, '/books')
    const downloading = phone.waitForEvent('download')
    await phone.getByRole('link', { name: new RegExp(`^تحميل.*: ${own.subject.name}$`) }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toBe(`كتاب ${own.subject.name}.pdf`)
    expect(readFileSync(await download.path()).equals(readFileSync(own.path))).toBe(true)
  } finally {
    await second.close()
  }
})

test('another student and a teacher of another subject get nothing of the book', async ({ page }, testInfo) => {
  const [book, foreign] = [await prepare(testInfo, 3), await prepare(testInfo, 4)]
  const teacher = newPerson(testInfo, GROUP, 5, 'TEACHER')
  const teacherId = await insertAccount(teacher, 'TEACHER')
  const { id: offeringId } = await db.offering.findFirstOrThrow({ where: { subjectId: foreign.subject.id } })
  await db.teacherAssignment.create({ data: { offeringId, teacherId, startedById: teacherId, startedOn: new Date('2026-09-01') } })

  const file = `/api/books/files/${book.edition.currentFileId}`
  for (const person of [foreign.student, teacher]) {
    await test.step(person.home, async () => {
      await page.context().clearCookies()
      await logIn(page, person)
      await open(page, '/books')
      await expect(readLink(page, foreign.subject.name)).toBeVisible()
      await expect(page.getByText(book.subject.name)).toHaveCount(0)
      for (const address of [`/books/${book.edition.id}`, `${file}/download`]) {
        await open(page, address)
        await expect(page).toHaveURL('/403')
        await expect(page.getByText(messages.auth.forbidden)).toBeVisible()
      }
      const answer = await page.evaluate(async (path) => {
        const response = await fetch(path)
        return [response.status, await response.text()]
      }, `${file}/pages/1`)
      expect(answer).toEqual([403, '{"reason":"forbidden"}'])
    })
  }
})

test('the account is deactivated, or the class was a mistake, while the book is open', async ({ page }, testInfo) => {
  const [gone, mistaken] = [await prepare(testInfo, 6), await prepare(testInfo, 7)]
  const cases = [
    { ...gone, address: '/login?expired=1', change: (id: string) => db.user.update({ where: { id }, data: { deactivatedAt: new Date() } }) },
    {
      ...mistaken, address: '/403',
      change: async (studentId: string) => {
        const { id: mistakeActionId } = await db.studentAction.create({ data: { studentId, createdAt: new Date() } })
        await db.classMembership.updateMany({ where: { studentId }, data: { mistakeActionId } })
      },
    },
  ]
  for (const { student, edition, address, change } of cases) {
    await test.step(address, async () => {
      await page.context().clearCookies()
      await logIn(page, student)
      // The next two pages are loaded ahead. A refused one would end the reading before the jump
      const ahead = page.waitForResponse((response) => response.url().endsWith('/pages/3'))
      await open(page, `/books/${edition.id}`)
      await drawn(page)
      await (await ahead).finished()
      const { id } = await db.user.findFirstOrThrow({ where: { phoneNumber: student.phoneNumber } })
      await change(id)
      await jump(page, 9)
      await expect(page).toHaveURL(address)
      await expect(page.locator('canvas')).toHaveCount(0)
      await open(page, `/api/books/files/${edition.currentFileId}/download`)
      await expect(page).toHaveURL(address)
    })
  }
})

test('after a logout in another tab, no list of books stays or comes back', async ({ page, context }, testInfo) => {
  const { subject, student } = await prepare(testInfo, 8)
  const name = page.getByRole('heading', { name: subject.name })
  const books = page.getByRole('main').getByRole('link', { name: t.myBooks })
  const logOut = async () => {
    const other = await context.newPage()
    await open(other, '/student/dashboard')
    await button(other, messages.navigation.logout).click()
    await expect(other).toHaveURL(/\/login/)
    await other.close()
  }

  await logIn(page, student)
  await books.click()
  await expect(name).toBeVisible()
  await logOut()
  await expect(page).toHaveURL(/\/login/, { timeout: 15_000 })
  await expect(name).toHaveCount(0)

  // The list is not open any more, but the router still has it for the back button
  await logIn(page, student)
  await books.click()
  await expect(name).toBeVisible()
  await page.getByRole('link', { name: messages.app.name }).click()
  await expect(books).toBeVisible()
  await logOut()
  await page.goBack({ waitUntil: 'commit' })
  await expect(page).toHaveURL(/\/login/, { timeout: 15_000 })
  await expect(name).toHaveCount(0)
})
