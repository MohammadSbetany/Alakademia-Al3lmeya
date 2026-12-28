import { randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import { ADMIN, logIn, messages, STUDENT, submitLogin, TEACHER } from './accounts'
import {
  db, insertAccount, insertClass, insertCourse, insertExam, insertMember, insertStructureClass, insertStudent, newPerson, pastOrFutureYear,
} from './db'
import { ready } from './lecture-checks'
import { answerLost, hold, isAction, isApi, isPageData, isSiteCode, late, lost, meddle, slowPhone, swallowed } from './network'
import { test } from './test'

// Students and teachers on slow mobile data that drops, with old phones. Only on the project of the phone.
// The exam without any connection is in exam-taking.spec.ts, a lost save of the attendance in attendance.spec.ts

const t = messages.connection
const GROUP = 30
let ids: Awaited<ReturnType<typeof insertClass>>

test.skip(({ viewport }) => viewport?.width !== 360, 'only on the phone')
test.beforeAll(async ({}, testInfo) => {
  ids = await insertClass(testInfo, GROUP)
})
test.afterAll(() => db.$disconnect())

const waitLine = (page: Page) => page.locator('[data-wait-line]')
const inMain = (page: Page) => page.getByRole('main')
const absent = (page: Page, name: string) => page.getByRole('button', { name: `${messages.lectures.status.ABSENT}: ${name}` })
/** The page was never loaded again by the browser, so nothing that was typed is lost */
const mark = (page: Page) => page.evaluate(() => { Object.assign(window, { sameVisit: true }) })
const isMarked = (page: Page) => page.evaluate(() => 'sameVisit' in window)

test('a tap on a link shows a sign at once, a lost page is asked for again, and the open page stays', async ({ page }) => {
  await logIn(page, STUDENT)
  const link = inMain(page).getByRole('link', { name: messages.grades.title })
  await ready(link)
  await mark(page)
  const requests = await meddle(page, isPageData, lost)
  await link.click()
  await expect(waitLine(page)).toBeVisible()
  await expect(page.getByText(t.slow)).toBeVisible({ timeout: 12_000 })
  expect(requests.count).toBeGreaterThan(2)
  await expect(link).toBeVisible()

  await requests.stop()
  await expect(page).toHaveURL('/student/grades', { timeout: 15_000 })
  await expect(waitLine(page)).toHaveCount(0)
  await expect(page.getByText(t.slow)).toHaveCount(0)
  expect(await isMarked(page)).toBe(true)
})

test('another link counts while the first page does not come', async ({ page }) => {
  await logIn(page, STUDENT)
  await ready(inMain(page).getByRole('link', { name: messages.grades.title }))
  await mark(page)
  await meddle(page, (request) => isPageData(request) && request.url().includes('/student/grades'), swallowed)
  await inMain(page).getByRole('link', { name: messages.grades.title }).click()
  await expect(waitLine(page)).toBeVisible()
  await inMain(page).locator('a[href="/student/exams"]').first().click()
  await expect(page).toHaveURL('/student/exams')
  await expect(waitLine(page)).toHaveCount(0)
  expect(await isMarked(page)).toBe(true)
})

test('no page is loaded in advance', async ({ page }) => {
  const ahead: string[] = []
  page.on('request', (request) => {
    if ('next-router-prefetch' in request.headers()) ahead.push(request.url())
  })
  for (const who of [STUDENT, TEACHER, ADMIN]) {
    await logIn(page, who)
    await ready(inMain(page).getByRole('link').first())
    await page.waitForLoadState('networkidle')
    await page.context().clearCookies()
  }
  expect(ahead).toEqual([])
})

test('until the code of the page is here, nothing can be tapped or typed in vain', async ({ page }) => {
  await logIn(page, TEACHER)
  const code = await hold(page, isSiteCode)
  await page.goto(`/teacher/offerings/${ids.own.offering}/activities`, { waitUntil: 'commit' })
  const field = page.locator('[data-grade]').first()
  const tap = async () => {
    const { x, y, width, height } = (await field.boundingBox())!
    await page.mouse.click(x + width / 2, y + height / 2)
  }
  await expect(waitLine(page)).toBeVisible()
  await tap()
  await expect(field).not.toBeFocused()

  code.letGo()
  await expect(waitLine(page)).toHaveCount(0)
  await tap()
  await expect(field).toBeFocused()
  await page.keyboard.type('12')
  await page.locator('[data-save-bar]').getByRole('button').click()
  await expect.poll(() => db.enteredGrade.count({ where: { offeringId: ids.own.offering } })).toBe(1)
})

test('the login works before the code of the page is here', async ({ page }) => {
  const code = await hold(page, isSiteCode)
  await page.goto('/login', { waitUntil: 'commit' })
  await submitLogin(page, STUDENT)
  await expect(page).toHaveURL(STUDENT.home)
  code.letGo()
})

test('code that never arrives: the page says so, and loads again', async ({ page }) => {
  await logIn(page, TEACHER)
  const requests = await meddle(page, isSiteCode, (route, number) => (number === 4 ? undefined : route.fallback()))
  await page.goto(`/teacher/lectures/${ids.own.lecture}`, { waitUntil: 'commit' })
  await expect(page.getByText(t.pageSlow)).toBeVisible({ timeout: 25_000 })
  expect(requests.count).toBeGreaterThan(3)
  await page.getByRole('link', { name: t.reload }).click()
  await ready(absent(page, STUDENT.fullName))
  await expect(page.getByText(t.pageSlow)).toHaveCount(0)
})

test('login: a lost answer and no answer keep the numbers, and a double tap logs in once', async ({ page }) => {
  await page.clock.install()
  await page.goto('/login')
  await ready(page.getByRole('button', { name: messages.login.submit }))
  const typed = () => page.getByRole('textbox').evaluateAll((all) => all.map((field) => (field as HTMLInputElement).value))
  const alert = inMain(page).getByRole('alert')

  const first = await meddle(page, isAction, lost)
  await submitLogin(page, STUDENT)
  await expect(alert).toHaveText(t.noAnswer)
  expect(await typed()).toEqual([STUDENT.phoneNumber, STUDENT.idNumber])
  await first.stop()

  const second = await meddle(page, isAction, swallowed)
  const button = page.getByRole('button', { name: messages.login.submit })
  await button.dblclick()
  await expect(alert).toHaveCount(0)
  expect(second.count).toBe(1)
  await page.clock.fastForward(31_000)
  await expect(alert).toHaveText(t.noAnswer)
  expect(await typed()).toEqual([STUDENT.phoneNumber, STUDENT.idNumber])
  await second.stop()

  await button.click()
  await expect(page).toHaveURL(STUDENT.home)
})

test('attendance of 40 students on a slow phone: an answer after 8 seconds, and a refresh that is lost', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  const course = await insertCourse(testInfo, GROUP, 1, { students: 40 })
  await logIn(page, course.teacher)
  const lecture = await course.lecture()
  await page.goto(`/teacher/lectures/${lecture}`)
  await slowPhone(page)
  await ready(absent(page, course.names[39]))
  await mark(page)
  const saves = await meddle(page, isApi, late(8_000))
  const refreshes = await meddle(page, isPageData, lost)
  await page.getByRole('button', { name: messages.lectures.action.restPresent }).click()
  await absent(page, course.names[39]).click()
  const bar = page.locator('[data-save-bar]')
  await bar.getByRole('button').click()
  await expect(bar.getByRole('button')).toBeDisabled()
  await bar.getByRole('button').click({ force: true })
  await expect(bar).toContainText(messages.lectures.saved, { timeout: 20_000 })
  expect(saves.count).toBe(1)
  expect(await db.attendance.count({ where: { lectureId: lecture } })).toBe(40)

  await expect.poll(() => refreshes.count).toBeGreaterThan(1)
  await expect(absent(page, course.names[39])).toHaveAttribute('aria-pressed', 'true')
  await refreshes.stop()
  expect(await isMarked(page)).toBe(true)
})

test('a form of admin: a lost answer says that the change may be saved, and no answer ends after 30 seconds', async ({ page }) => {
  await logIn(page, ADMIN)
  await page.clock.install()
  await page.goto('/admin/subjects')
  const form = inMain(page).locator('form').first()
  const name = `مادة بطيئة ${Date.now()}`
  const [field, button] = [form.getByRole('textbox').first(), form.getByRole('button')]
  await ready(button)
  await field.fill(name)

  const none = await meddle(page, isAction, swallowed)
  await button.dblclick()
  await expect(button).toBeDisabled()
  await page.clock.fastForward(31_000)
  await expect(form).toContainText(t.maybeSaved)
  expect(none.count).toBe(1)
  await none.stop()
  expect(await db.subject.count({ where: { name } })).toBe(0)

  const once = await meddle(page, isAction, answerLost)
  await button.click()
  await expect.poll(() => once.count).toBe(1)
  await expect(form).toContainText(t.maybeSaved)
  await expect(field).toHaveValue(name)
  await once.stop()
  // It was saved, and the second try says so instead of making another one
  await button.click()
  await expect(form).toContainText(messages.academics.subjectNameTaken)
  expect(await db.subject.count({ where: { name } })).toBe(1)
})

test('the release of grades: a lost answer says that it may be saved, and the second try releases nothing twice', async ({ page }, testInfo) => {
  const g = messages.grades
  const year = await pastOrFutureYear(1930 + testInfo.repeatEachIndex)
  const klass = await insertStructureClass(year.id, `صف شبكة ${randomUUID().slice(0, 8)}`, 1, [{ name: `مادة شبكة ${randomUUID().slice(0, 8)}` }])
  const [{ id: offeringId, name }] = klass.offerings
  await db.offering.update({ where: { id: offeringId }, data: { activitiesPercentage: 100 } })
  const studentId = await insertAccount(newPerson(testInfo, GROUP, 3))
  await insertMember(studentId, klass.id, [offeringId], year.startDate.toISOString().slice(0, 10))
  const { id: enrollmentId } = await db.enrollment.findFirstOrThrow({ where: { offeringId } })
  const { id: savedById } = await db.user.findFirstOrThrow({ where: { phoneNumber: ADMIN.phoneNumber } })
  await db.enteredGrade.create({ data: { enrollmentId, offeringId, number: 1, value: 80, outOf: 100, savedById, savedAt: new Date() } })
  const releases = () => db.gradeRelease.count({ where: { enrollmentId } })

  await logIn(page, ADMIN)
  await page.goto(`/admin/grades/release?year=${year.id}&class=${klass.id}`)
  const begin = inMain(page).getByRole('button', { name: g.release, exact: true })
  await ready(begin)
  await inMain(page).getByRole('listitem').filter({ hasText: name }).getByRole('checkbox').first().check()
  await begin.click()
  const dialog = page.getByRole('dialog')
  const answers = await meddle(page, isAction, answerLost)
  // The release, and once more when it has a warning
  await expect(async () => {
    if ((await releases()) === 0) await dialog.getByRole('button').first().click({ timeout: 500 })
    expect(await releases()).toBe(1)
  }).toPass({ timeout: 15_000 })
  await expect(page.getByText(t.maybeSaved)).toBeVisible()
  await answers.stop()
  await dialog.getByRole('button').first().click()
  await expect(page.getByText(g.releaseDone)).toBeVisible()
  expect(await releases()).toBe(1)
})

test('practice: a lost choice is sent again by itself, and a lost submission counts once', async ({ page }) => {
  await logIn(page, STUDENT)
  await page.goto(`/student/practice/${ids.own.practice}`)
  const choice = page.getByRole('radio').first()
  await ready(choice)
  const save = await meddle(page, isApi, (route, number) => (number === 1 ? lost(route) : route.fallback()))
  await choice.check()
  const state = page.locator('[data-save-state]')
  await expect(state).toHaveText(messages.questionBank.connectionLost)
  await expect(state).toContainText(messages.examTaking.saved, { timeout: 10_000 })
  await save.stop()

  const submission = await meddle(page, isApi, answerLost)
  await page.getByRole('button', { name: messages.examTaking.submit }).click()
  const dialog = page.getByRole('dialog')
  const submit = dialog.getByRole('button', { name: messages.examTaking.submit, exact: true })
  await submit.click()
  await expect(dialog).toContainText(messages.examTaking.submitFailed)
  await submission.stop()
  const { submittedAt } = await db.practiceExam.findUniqueOrThrow({ where: { id: ids.own.practice } })
  expect(submittedAt).not.toBeNull()
  await submit.click()
  await expect(page).toHaveURL(`/student/practice/${ids.own.practice}/result`)
  const after = await db.practiceExam.findUniqueOrThrow({ where: { id: ids.own.practice } })
  expect(after.submittedAt).toEqual(submittedAt)
})

test('a whole exam on a slow phone, with every third request lost before or after the site', async ({ page }, testInfo) => {
  test.setTimeout(150_000)
  const m = messages.examTaking
  const count = 8
  const person = newPerson(testInfo, GROUP, 2)
  const { studentId } = await insertStudent(person, ids)
  const examId = await insertExam({
    offering: ids.offering, subject: ids.subject, addedBy: studentId, name: `شبكة ضعيفة ${testInfo.repeatEachIndex}`,
    texts: Array.from({ length: count }, (_, i) => `سؤال شبكة ${testInfo.repeatEachIndex} - ${i + 1}`),
  })
  await logIn(page, person)
  await page.goto(`/exams/${examId}`)
  await slowPhone(page)
  const dialog = page.getByRole('dialog')
  const start = page.getByRole('button', { name: m.start })
  await ready(start)

  // The exam has begun, and only the answer is lost
  const begin = await meddle(page, isApi, answerLost)
  await start.click()
  await dialog.getByRole('button', { name: m.start, exact: true }).click()
  await expect(page.getByText(t.noAnswer)).toBeVisible()
  await begin.stop()
  expect(await db.examAttempt.count({ where: { examId } })).toBe(1)
  await page.getByRole('main').getByRole('link', { name: m.resume }).click({ timeout: 30_000 })

  let turn = 0
  await meddle(page, isApi, (route) => {
    turn++
    return turn % 6 === 0 ? answerLost(route) : turn % 3 === 0 ? lost(route) : route.fallback()
  })
  for (let i = 1; i <= count; i++) {
    await expect(page.getByRole('heading', { level: 2, name: `السؤال ${i} من ${count}` })).toBeVisible({ timeout: 30_000 })
    await page.getByRole('radio').nth(i % 4).check()
    if (i < count) await page.getByRole('button', { name: m.next, exact: true }).click()
  }
  await page.getByRole('button', { name: m.submit }).click()
  const submit = dialog.getByRole('button', { name: m.submit, exact: true })
  await expect(async () => {
    if (await submit.isEnabled({ timeout: 500 }).catch(() => false)) await submit.click({ timeout: 1000 })
    await expect(page.getByRole('radio')).toHaveCount(0, { timeout: 2000 })
  }).toPass({ timeout: 60_000 })

  const attempts = await db.examAttempt.findMany({ where: { examId }, include: { answers: true } })
  expect(attempts).toHaveLength(1)
  expect(attempts[0].endKind).toBe('SUBMITTED')
  expect(attempts[0].answers).toHaveLength(count)
})

test('the reader: a lost part of its code is asked for again', async ({ page }) => {
  await logIn(page, ADMIN)
  let bad = 0
  await meddle(page, isSiteCode, async (route) => {
    const response = await route.fetch()
    const body = await response.text()
    // The part with pdfjs, which is loaded only here
    if (body.length > 300_000 && body.includes('GlobalWorkerOptions') && bad++ === 0) return lost(route)
    return route.fulfill({ response, body })
  })
  await page.goto(`/books/${ids.edition}`)
  await expect(async () => {
    const retry = page.getByRole('button', { name: messages.failed.retry })
    if (await retry.isVisible()) await retry.click()
    await expect(page.locator('canvas')).toHaveCount(1, { timeout: 3000 })
  }).toPass({ timeout: 20_000 })
  expect(bad).toBeGreaterThan(0)
})
