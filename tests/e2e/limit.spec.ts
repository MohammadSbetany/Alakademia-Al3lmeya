import { randomUUID } from 'node:crypto'
import { expect, type Page, type TestInfo } from '@playwright/test'
import { ADMIN, logIn, messages, STUDENT, TEACHER, type Account } from './accounts'
import { PORT } from './env'
import { db, insertClass, insertExam, insertStudent, newPerson, projectNumber } from './db'
import { test } from './test'

// What a person sees when the site answers 429 (security-operations 1.6 and 1.7). Every 429 here is a real one: the test
// first uses up the limit with other requests of the same session. The mobile project is 360 × 640

const { busy } = messages.auth
const { connectionLost } = messages.questionBank
const t = messages.examTaking
const TEN_SECONDS = 10_000
const MINUTE = 60_000
// These routes have no GET, so the answer is 405 without any work
const CHEAP = '/api/lectures/x/attendance'
const CHEAP_EXAM = '/api/attempts/x/page'
// Without the HTTPS proxy of WebKit, whose certificate Node.js does not know. The limits are the same
const SITE = `http://localhost:${PORT}`

let ids: Awaited<ReturnType<typeof insertClass>>
test.beforeAll(async ({}, testInfo) => {
  ids = await insertClass(testInfo, 22)
})
test.afterAll(() => db.$disconnect())
test.describe.configure({ timeout: 180_000 })

const leftOf = (length: number) => length - (Date.now() % length)

/** Uses up one limit of the session of this page, when at least `need` ms of its window are left */
async function useUp(page: Page, kind: 'pages' | 'exam', need = kind === 'pages' ? 7_000 : 25_000) {
  const [path, max, length] = kind === 'pages' ? [CHEAP, 120, TEN_SECONDS] : [CHEAP_EXAM, 240, MINUTE]
  const cookie = (await page.context().cookies()).map(({ name, value }) => `${name}=${value}`).join('; ')
  if (leftOf(length) < need) await page.waitForTimeout(leftOf(length) + 50)
  const statuses = await Promise.all(
    Array.from({ length: max + 5 }, async () => {
      const response = await fetch(SITE + path, { headers: { cookie } })
      await response.arrayBuffer()
      return response.status
    })
  )
  expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(5)
}
/** The limit is over */
const waitFor = (page: Page, length: number) => page.waitForTimeout(leftOf(length) + 200)

const button = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name, exact: true })
const inDialog = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true })

/** The page of the site is still there, and not the error page or the small page */
async function expectSamePage(page: Page, path: string | RegExp) {
  await expect(page).toHaveURL(path)
  await expect(page.getByRole('heading', { name: messages.failed.title })).toHaveCount(0)
  await expectNoScrolling(page)
}
async function expectNoScrolling(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}
const look = (page: Page, testInfo: TestInfo, name: string) =>
  page.screenshot({ path: testInfo.outputPath(`${name}.png`) })

async function expectSmallPage(page: Page) {
  await expect(page.getByRole('heading', { name: busy })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
  await expectNoScrolling(page)
}

test('a page and a link: the small page, and its link loads the same address', async ({ page }, testInfo) => {
  await logIn(page, STUDENT)
  await useUp(page, 'pages')
  await page.goto('/student/exams?x=1')
  await expectSmallPage(page)
  await look(page, testInfo, 'small-page')
  await waitFor(page, TEN_SECONDS)
  await page.getByRole('link', { name: messages.failed.retry }).click()
  await expect(page).toHaveURL('/student/exams?x=1')
  await expect(page.getByRole('heading', { name: t.listTitle, level: 1 })).toBeVisible()

  await useUp(page, 'pages')
  await page.getByRole('link', { name: messages.academics.page.myClasses }).first().click()
  await expectSmallPage(page)
  await expect(page).toHaveURL('/student/classes')
})

test('the login form keeps what was typed', async ({ browser }) => {
  // An address of its own, because the limit of a visitor counts for the address
  const address = `10.7.0.${projectNumber(test.info()) + 1}`
  const context = await browser.newContext({ extraHTTPHeaders: { 'x-real-ip': address } })
  const page = await context.newPage()
  if (leftOf(MINUTE) < 30_000) await page.waitForTimeout(leftOf(MINUTE) + 50)
  await page.goto('/login')
  await page.getByLabel(messages.fields.phoneNumber).fill(STUDENT.phoneNumber)
  await page.getByLabel(messages.fields.idNumber).fill(STUDENT.idNumber)
  let left = 3_000
  await Promise.all(Array.from({ length: 50 }, async () => {
    while (left-- > 0) await (await fetch(SITE + CHEAP, { headers: { 'x-real-ip': address } })).arrayBuffer()
  }))
  await page.getByRole('button', { name: messages.login.submit }).click()
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(busy)
  await expectSamePage(page, '/login')
  await expect(page.getByLabel(messages.fields.phoneNumber)).toHaveValue(STUDENT.phoneNumber)
  await expect(page.getByLabel(messages.fields.idNumber)).toHaveValue(STUDENT.idNumber)
  await context.close()
})

test('the form of an account keeps what was typed', async ({ page }, testInfo) => {
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts/create')
  const person = newPerson(testInfo, 22, 50)
  const main = page.getByRole('main')
  await main.getByLabel(messages.accounts.fullName).fill(person.fullName)
  await main.getByLabel(messages.fields.phoneNumber).fill(person.phoneNumber)
  await main.getByLabel(messages.fields.idNumber).fill(person.idNumber)
  await main.getByLabel(messages.accounts.role).selectOption('STUDENT')
  await useUp(page, 'pages')
  await button(page, messages.accounts.create.title).click()
  await expect(main.getByText(busy)).toBeVisible()
  await expectSamePage(page, '/admin/accounts/create')
  await expect(main.getByLabel(messages.accounts.fullName)).toHaveValue(person.fullName)
  await expect(main.getByLabel(messages.fields.phoneNumber)).toHaveValue(person.phoneNumber)
  await expect(main.getByLabel(messages.fields.idNumber)).toHaveValue(person.idNumber)
  await expect(main.getByLabel(messages.accounts.role)).toHaveValue('STUDENT')
  expect(await db.user.count({ where: { phoneNumber: person.phoneNumber } })).toBe(0)

  await waitFor(page, TEN_SECONDS)
  await button(page, messages.accounts.create.title).click()
  await expect.poll(() => db.user.count({ where: { phoneNumber: person.phoneNumber } })).toBe(1)
})

test('a form with useChange keeps what was typed', async ({ page }, testInfo) => {
  await logIn(page, ADMIN)
  await page.goto('/admin/subjects')
  const name = `مادة مشغولة ${testInfo.project.name} ${testInfo.repeatEachIndex}`
  const field = page.getByRole('main').getByLabel(messages.academics.pages.subjectName)
  await field.fill(name)
  await useUp(page, 'pages')
  await button(page, messages.academics.new.addSubject).click()
  await expect(page.getByRole('main').getByText(connectionLost)).toBeVisible()
  await expectSamePage(page, '/admin/subjects')
  await expect(field).toHaveValue(name)
  await look(page, testInfo, 'use-change')
  await waitFor(page, TEN_SECONDS)
  await button(page, messages.academics.new.addSubject).click()
  await expect(field).toHaveValue('')
  expect(await db.subject.count({ where: { name } })).toBe(1)
})

test('a search keeps its words and the students that were chosen, and the logout keeps the page', async ({ page }, testInfo) => {
  const names = [51, 52].map((number) => newPerson(testInfo, 22, number))
  for (const person of names) await insertStudent(person, ids.own)
  await logIn(page, ADMIN)
  const path = `/admin/classes/${ids.klass}/students/add`
  await page.goto(path)
  const main = page.getByRole('main')
  const search = main.getByLabel(messages.academics.pages.studentSearch)
  await search.fill(names[0].fullName)
  await button(page, messages.academics.pages.search).click()
  // The list shows all students first. The answer of the search also brings a new field
  await expect(main.getByRole('checkbox', { name: names[1].fullName })).toHaveCount(0)
  await main.getByRole('checkbox', { name: names[0].fullName }).check()

  await search.fill(names[1].fullName)
  await useUp(page, 'pages')
  await button(page, messages.academics.pages.search).click()
  await expect(main.getByText(busy)).toBeVisible()
  await expectSamePage(page, path)
  await expect(search).toHaveValue(names[1].fullName)
  await expect(main.getByRole('checkbox', { name: names[0].fullName })).toBeChecked()
  await look(page, testInfo, 'search')
  await page.getByRole('banner').getByRole('button', { name: messages.navigation.logout }).click()
  await expect(page.getByRole('banner').getByText(busy)).toBeVisible()
  await expectSamePage(page, path)
  await page.evaluate(() => scrollTo(0, 0))
  await look(page, testInfo, 'logout')

  await waitFor(page, TEN_SECONDS)
  await button(page, messages.academics.pages.search).click()
  await expect(main.getByRole('checkbox', { name: names[1].fullName })).toBeVisible()
  await expect(main.getByText(busy)).toHaveCount(0)
  // The choice of the first search
  await expect(main.getByRole('button', { name: `${messages.academics.new.takeOut}: ${names[0].fullName}` })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: messages.navigation.logout }).click()
  await expect(page).toHaveURL('/login')
})

test('the search of accounts keeps its words', async ({ page }) => {
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts')
  const search = page.getByRole('search').getByLabel(messages.accounts.list.search)
  await search.fill('طالب')
  await page.getByRole('search').getByLabel(messages.accounts.status).selectOption('inactive')
  await useUp(page, 'pages')
  await page.getByRole('search').getByRole('button', { name: messages.accounts.list.submit, exact: true }).click()
  await expect(page.getByRole('search').getByText(busy)).toBeVisible()
  await expectSamePage(page, '/admin/accounts')
  await expect(search).toHaveValue('طالب')
  await expect(page.getByRole('search').getByLabel(messages.accounts.status)).toHaveValue('inactive')
})

test('the attendance keeps what was chosen', async ({ page }, testInfo) => {
  await logIn(page, TEACHER)
  const path = `/teacher/lectures/${ids.own.lecture}`
  await page.goto(path)
  const choice = page.getByRole('button', { name: `${messages.lectures.status.ABSENT}: ${STUDENT.fullName}` })
  await choice.click()
  await useUp(page, 'pages')
  await button(page, messages.lectures.action.save).click()
  await expect(page.locator('[data-save-bar]').getByText(busy)).toBeVisible()
  await expectSamePage(page, path)
  await expect(choice).toHaveAttribute('aria-pressed', 'true')
  await look(page, testInfo, 'attendance')
  const saved = () => db.attendance.count({ where: { lectureId: ids.own.lecture, status: 'ABSENT' } })
  expect(await saved()).toBe(0)
  await waitFor(page, TEN_SECONDS)
  await button(page, messages.lectures.action.save).click()
  await expect(page.getByText(messages.lectures.saved, { exact: true })).toBeVisible()
  expect(await saved()).toBe(1)
})

test('the reader offers a second try', async ({ page }, testInfo) => {
  await logIn(page, ADMIN)
  // The reader loads the next pages in advance, so they are held back first
  const ahead = /\/pages\/[23]$/
  await page.route(ahead, (route) => route.abort())
  await page.goto(`/books/${ids.edition}`)
  await expect(page.locator('canvas').first()).toBeVisible()
  await page.unroute(ahead)
  await useUp(page, 'pages')
  await page.getByRole('button', { name: messages.books.nextPage }).click()
  await expect(page.getByText(messages.books.pageFailed)).toBeVisible()
  await expectSamePage(page, new RegExp(`/books/${ids.edition}`))
  await look(page, testInfo, 'reader')
  await waitFor(page, TEN_SECONDS)
  await page.getByRole('button', { name: messages.failed.retry }).click()
  await expect(page.getByText(messages.books.pageFailed)).toHaveCount(0)
  await expect(page.locator('canvas').first()).toBeVisible()
})

/** A new student with a new exam */
async function prepare(testInfo: TestInfo, number: number) {
  const person = newPerson(testInfo, 22, number)
  const { studentId } = await insertStudent(person, ids)
  const name = `مشغول ${testInfo.project.name} ${testInfo.repeatEachIndex} ${number}`
  const exam = await insertExam({
    offering: ids.offering, subject: ids.subject, addedBy: studentId, name, texts: [1, 2, 3, 4].map((i) => `سؤال ${name} - ${i}`),
  })
  return { person, exam }
}
const radio = (page: Page, index = 0) => page.getByRole('radio').nth(index)
const saveState = (page: Page) => page.locator('[data-save-state]')
const answers = (examId: string) => db.examAnswer.count({ where: { examId } })

async function begin(page: Page, person: Account, exam: string) {
  await logIn(page, person)
  await page.goto(`/exams/${exam}`)
  await page.getByRole('button', { name: t.start }).click()
  await inDialog(page, t.start).click()
  await expect(radio(page)).toBeVisible()
}

test('an exam goes on when the limit of the pages is used up', async ({ page }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 60)
  await begin(page, person, exam)
  await useUp(page, 'pages')
  await radio(page).check()
  await expect(saveState(page)).toHaveText(`✓ ${t.saved}`)
  expect(await answers(exam)).toBe(1)
})

test('an exam that is refused loses no choice, and sends them by itself', async ({ page }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 61)
  await begin(page, person, exam)
  await useUp(page, 'exam', 45_000)
  for (let i = 0; i < 3; i++) {
    await radio(page, i).check()
    await page.getByRole('button', { name: t.next, exact: true }).click()
  }
  await expect(saveState(page)).toContainText('عددها: 3')
  expect(await answers(exam)).toBe(0)
  await look(page, testInfo, 'exam')
  // The submission is refused too, and says so
  await page.getByRole('button', { name: t.submit }).click()
  await inDialog(page, t.submit).click()
  await expect(page.getByText(t.submitFailed)).toBeVisible()
  await inDialog(page, messages.examTaking.back).click()
  await expectNoScrolling(page)
  // Also after the page was closed and opened again
  await page.close({ runBeforeUnload: false })
  const again = await page.context().newPage()
  await again.goto(`/exams/${exam}/attempt`)
  await expect(again.getByText(messages.examTakingNew.openFailed)).toBeVisible()
  await waitFor(again, MINUTE)
  await again.getByRole('button', { name: messages.examTakingNew.retry }).click()
  await expect(saveState(again)).toHaveText(`✓ ${t.saved}`, { timeout: 20_000 })
  expect(await answers(exam)).toBe(3)
})

test('the page of a running exam sends refused choices without a click', async ({ page }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 62)
  await begin(page, person, exam)
  await useUp(page, 'exam')
  await radio(page, 1).check()
  await expect(saveState(page)).toContainText('عددها: 1')
  await expect(saveState(page)).toHaveText(`✓ ${t.saved}`, { timeout: MINUTE + 15_000 })
  expect(await answers(exam)).toBe(1)
})

test('a refused start keeps the answers before the exam', async ({ page }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 63)
  await db.examIntroQuestion.create({
    data: { type: 'OPEN', text: 'كيف حالك؟', boxes: [], required: true, createdAt: new Date(), seriesId: randomUUID(), examId: exam, position: 1 },
  })
  await logIn(page, person)
  await page.goto(`/exams/${exam}`)
  await page.getByRole('button', { name: t.start }).click()
  await page.getByRole('textbox').fill('الحمد لله')
  await useUp(page, 'exam', 35_000)
  await useUp(page, 'pages')
  await page.getByRole('button', { name: messages.examIntroAnswers.continue }).click()
  await inDialog(page, t.start).click()
  await expect(page.getByRole('main').getByText(busy)).toBeVisible()
  await page.waitForTimeout(1_000)
  await expectSamePage(page, `/exams/${exam}`)
  await expect(page.getByRole('textbox')).toHaveValue('الحمد لله')
  expect(await db.examAttempt.count({ where: { examId: exam } })).toBe(0)
  await waitFor(page, MINUTE)
  await page.getByRole('button', { name: messages.examIntroAnswers.continue }).click()
  await inDialog(page, t.start).click()
  await expect(radio(page)).toBeVisible()
})

test('a practice exam keeps a refused choice', async ({ page }) => {
  await logIn(page, STUDENT)
  await page.goto(`/student/practice/${ids.own.practice}`)
  await useUp(page, 'pages')
  await radio(page, 1).check()
  await expect(saveState(page)).toHaveText(connectionLost)
  await expect(radio(page, 1)).toBeChecked()
  await waitFor(page, TEN_SECONDS)
  await page.getByRole('button', { name: t.next, exact: true }).click()
  await radio(page).check()
  await expect(saveState(page)).toHaveText(`✓ ${t.saved}`)
  expect(await db.practiceQuestion.count({ where: { practiceExamId: ids.own.practice, optionKey: { not: null } } })).toBe(2)
})
