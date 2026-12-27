import { truncateSync } from 'node:fs'
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import { cutPdf, testPdf } from '../../scripts/test-pdf'
import { ADMIN, logIn, messages, type Account } from './accounts'
import { bookFile, newReader, newSubject, publish, test, testBook, watch } from './books-setup'
import { db, insertAccount, newPerson } from './db'

// Upload and publishing on the built site (spec 3, task 36). With the test S3 server: E2E_STORAGE=s3

const t = messages.books
const a = messages.books.admin
const GROUP = 6
// Two parts of 5 MB at most
const TWO_PARTS = { pages: 2, imageBytes: 4_000_000 }

test.describe.configure({ timeout: 90_000 })

const file = (page: Page, label: string) => page.getByLabel(label, { exact: true })
/** The card of one uploaded file that is not published */
const waiting = (page: Page, name: string) => page.getByRole('region', { name: a.waiting }).filter({ hasText: name })
const confirm = (page: Page, name: string = messages.ui.confirm) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
const drawn = (page: Page) => expect(page.getByRole('img').locator('canvas')).toBeVisible({ timeout: 20_000 })
const editionsOf = (subjectId: string) =>
  db.bookEdition.findMany({ where: { subjectId }, include: { files: true }, orderBy: { createdAt: 'asc' } })
const uploadsOf = (subjectId: string) => db.bookUpload.count({ where: { subjectId, removedAt: null } })

async function openSubject(page: Page, subjectId: string) {
  await page.goto(`/admin/books/${subjectId}`, { waitUntil: 'domcontentloaded' })
  // The fields and buttons work once React has the page. Not 'networkidle': the browser never ends a preloaded page that the
  // request limit refused
  await page.waitForFunction(() => {
    const controls = [...document.querySelectorAll('main input, main button')]
    return controls.length > 0 && controls.every((control) => Object.keys(control).some((key) => key.startsWith('__reactProps')))
  })
}

async function publishCard(page: Page, card: Locator) {
  await card.getByRole('button', { name: t.publish, exact: true }).click()
  await confirm(page, t.publish)
}

/** A second reader in a browser of its own */
async function readsAs(page: Page, person: Account, editionId: string) {
  await logIn(page, person)
  await page.goto(`/books/${editionId}`, { waitUntil: 'domcontentloaded' })
}

const student = (testInfo: TestInfo, number: number, subjectId: string) => newReader(testInfo, GROUP, number, subjectId)

test('upload with a lost connection, check, preview and publish', async ({ page, context }) => {
  const subject = await newSubject('رفع')
  const path = testBook('upload.pdf', TWO_PARTS)
  await logIn(page, ADMIN)
  await openSubject(page, subject.id)

  const parts: string[] = []
  await page.route(/\/api\/books\/uploads\/[^/]+\/parts\/\d+$/, async (route) => {
    const part = route.request().url().split('/').at(-1)!
    parts.push(part)
    // The connection goes while the second part is sent
    if (parts.join() !== '1,2') return route.continue()
    await context.setOffline(true)
    await route.abort('internetdisconnected')
  })
  await file(page, t.upload).setInputFiles(path)
  await expect(page.getByText(t.offline)).toBeVisible({ timeout: 30_000 })
  await context.setOffline(false)

  const card = waiting(page, 'upload.pdf')
  await expect(card).toBeVisible({ timeout: 40_000 })
  // The first part was not sent again
  expect(parts.filter((part) => part === '1')).toHaveLength(1)
  expect(parts.length).toBeGreaterThanOrEqual(3)
  expect(await editionsOf(subject.id)).toEqual([])

  await card.getByRole('link', { name: a.view }).click()
  await drawn(page)
  await openSubject(page, subject.id)
  await publishCard(page, card)
  await expect(page.getByText(a.published)).toBeVisible()
  const [edition] = await editionsOf(subject.id)
  expect(edition.files).toMatchObject([{ originalName: 'upload.pdf', pageCount: 2, sizeBytes: expect.any(Number) }])
})

test('cancel during the upload', async ({ page }) => {
  const subject = await newSubject('إلغاء')
  await logIn(page, ADMIN)
  await openSubject(page, subject.id)
  // The first part never arrives
  await page.route(/\/parts\/1$/, () => {})
  await file(page, t.upload).setInputFiles(testBook('cancel.pdf', TWO_PARTS))
  await page.getByRole('button', { name: t.cancelUpload }).click()

  await expect(file(page, t.upload)).toBeVisible()
  await expect.poll(() => uploadsOf(subject.id)).toBe(0)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('wrong files', async ({ page }) => {
  const subject = await newSubject('خطأ')
  const good = testPdf({ pages: 3 })
  const large = bookFile('large.pdf', good)
  // One byte more than 500 MB, without taking the space
  truncateSync(large, 500 * 1024 * 1024 + 1)
  await logIn(page, ADMIN)
  await openSubject(page, subject.id)

  for (const [path, message] of [
    [bookFile('text.txt', Buffer.from('text')), t.notPdf],
    [large, t.tooLarge],
    [bookFile('empty.pdf', Buffer.alloc(0)), t.damaged],
    // These the server refuses after the upload
    [bookFile('cut.pdf', cutPdf(good)), t.damaged],
    [testBook('locked.pdf', { pages: 2, lock: { password: 'secret' } }), t.password],
    [bookFile('not.pdf', Buffer.from('not a PDF file at all')), t.notPdf],
  ]) {
    await openSubject(page, subject.id)
    await file(page, t.upload).setInputFiles(path)
    await expect(page.getByText(message, { exact: true }), path).toBeVisible({ timeout: 30_000 })
  }
  await expect(page.getByRole('region', { name: a.waiting })).toHaveCount(0)
  expect(await uploadsOf(subject.id)).toBe(0)
  expect(await editionsOf(subject.id)).toEqual([])
})

test('replace the file, add an edition, hide and show', async ({ page, browser }, testInfo) => {
  const subject = await newSubject('طبعات')
  const first = await publish(subject.id, testBook('old.pdf', { pages: 3 }))
  // A year that starts after all others, for the new edition
  const later = { startDate: new Date('2500-09-01'), endDate: new Date('2501-06-30') }
  if (!(await db.academicYear.findFirst({ where: later }))) {
    await db.academicYear.create({
      data: {
        ...later,
        semester1Start: later.startDate, semester1End: new Date('2501-01-15'),
        semester2Start: new Date('2501-02-01'), semester2End: later.endDate,
      },
    })
  }
  await logIn(page, ADMIN)
  await openSubject(page, subject.id)

  await file(page, t.replace).setInputFiles(testBook('new.pdf', { pages: 4 }))
  await publishCard(page, waiting(page, 'new.pdf'))
  await expect(page.getByText(a.published)).toBeVisible()
  let [edition] = await editionsOf(subject.id)
  expect(edition.files).toHaveLength(2)
  expect(edition.files.find(({ id }) => id === edition.currentFileId)!.originalName).toBe('new.pdf')

  await file(page, t.addEdition).setInputFiles(testBook('second.pdf', { pages: 5 }))
  const card = waiting(page, 'second.pdf')
  await card.getByLabel(a.startYear).selectOption({ label: '2500-2501' })
  await card.getByLabel(t.bookTitle).fill('الطبعة الجديدة')
  await publishCard(page, card)
  await expect(page.getByText(a.published)).toBeVisible()
  expect((await editionsOf(subject.id)).map(({ title }) => title)).toEqual([null, 'الطبعة الجديدة'])

  // The student of this year reads the first edition
  const reader = await browser.newContext()
  await watch(reader)
  const reading = await reader.newPage()
  await readsAs(reading, await student(testInfo, 1, subject.id), first.id)
  await drawn(reading)

  const article = page.getByRole('article').filter({ hasText: a.firstEdition })
  await article.getByRole('button', { name: new RegExp(`^${t.hide}:`) }).click()
  await confirm(page)
  await expect(article.getByText(a.hiddenState, { exact: true })).toBeVisible()
  await reading.reload({ waitUntil: 'domcontentloaded' })
  await expect(reading.getByText(t.hidden)).toBeVisible()
  await expect(reading.getByRole('img')).toHaveCount(0)

  await article.getByRole('button', { name: new RegExp(`^${t.show}:`) }).click()
  await confirm(page)
  await expect(article.getByText(a.hiddenState, { exact: true })).toHaveCount(0)
  await reading.reload({ waitUntil: 'domcontentloaded' })
  await drawn(reading)
  await reader.close()
  ;[edition] = await editionsOf(subject.id)
  expect(edition.hiddenAt).toBeNull()
})

test('two admins publish for one subject', async ({ page, browser }, testInfo) => {
  const subject = await newSubject('مديران')
  const second = newPerson(testInfo, GROUP, 2, 'ADMIN')
  await insertAccount(second, 'ADMIN')
  const context = await browser.newContext()
  await watch(context)
  const other = await context.newPage()
  await logIn(page, ADMIN)
  await logIn(other, second)

  await openSubject(page, subject.id)
  await file(page, t.upload).setInputFiles(testBook('one.pdf', { pages: 2 }))
  await expect(waiting(page, 'one.pdf')).toBeVisible({ timeout: 30_000 })
  await openSubject(other, subject.id)
  await file(other, t.upload).setInputFiles(testBook('two.pdf', { pages: 3 }))
  await expect(waiting(other, 'two.pdf')).toBeVisible({ timeout: 30_000 })

  await publishCard(page, waiting(page, 'one.pdf'))
  await expect(page.getByText(a.published)).toBeVisible()

  // The page of the second admin still shows no book
  await publishCard(other, waiting(other, 'two.pdf'))
  await expect(other.getByText(messages.academics.staleData)).toBeVisible()
  let [edition] = await editionsOf(subject.id)
  expect(edition.files).toMatchObject([{ originalName: 'one.pdf' }])

  // Their upload is not lost, and can still be published
  const card = waiting(other, 'two.pdf')
  await card.getByRole('radio', { name: t.replace }).check()
  await publishCard(other, card)
  await expect(other.getByText(a.published)).toBeVisible()
  ;[edition] = await editionsOf(subject.id)
  expect(edition.files.find(({ id }) => id === edition.currentFileId)!.originalName).toBe('two.pdf')
  await context.close()
})
