import { chromium, expect, test, type Page, type TestInfo } from '@playwright/test'
import { ADMIN, logIn, messages, RESULT_FROM, TEACHER, type Account } from './accounts'
import { db, insertClass, insertExam, insertStudent, newPerson } from './db'

// What a browser still has after a logout, and what the next person on the same device gets (question-bank-exams 12.8,
// exam-taking 6.4, 13.5, 14.6)

const t = messages.examTaking
let base: Awaited<ReturnType<typeof insertClass>>
test.beforeAll(async ({}, testInfo) => { base = await insertClass(testInfo, 4) })
test.afterAll(() => db.$disconnect())

const TEXT = 'سؤال سري'
async function prepare(testInfo: TestInfo, number: number, times: { startsIn?: number; endsIn?: number } = {}) {
  const person = newPerson(testInfo, 4, number)
  const { studentId } = await insertStudent(person, base)
  const name = `سرية ${testInfo.project.name} ${testInfo.repeatEachIndex} ${number}`
  const exam = await insertExam({
    offering: base.offering, subject: base.subject, addedBy: studentId, name, ...times,
    texts: Array.from({ length: 3 }, (_, i) => `${TEXT} ${name} - ${i + 1}`),
  })
  return { person, studentId, exam }
}
const logOut = async (page: Page) => {
  await page.getByRole('button', { name: messages.navigation.logout }).click()
  await expect(page).toHaveURL('/login')
}
const start = async (page: Page, exam: string) => {
  await page.goto(`/exams/${exam}`)
  await page.getByRole('button', { name: t.start }).click()
  await page.getByRole('dialog').getByRole('button', { name: t.start, exact: true }).click()
  await expect(page.getByRole('radio').first()).toBeVisible()
}
const stored = (page: Page) => page.evaluate(() => Object.entries(localStorage).map(([key, value]) => [key, String(value)]))

/** With the memory of the back button, which Playwright switches off */
async function withMemory(testInfo: TestInfo, run: (page: Page) => Promise<void>) {
  const browser = await chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] })
  try {
    const { baseURL, viewport, extraHTTPHeaders } = testInfo.project.use
    await run(await (await browser.newContext({ baseURL, viewport, extraHTTPHeaders })).newPage())
  } finally {
    await browser.close()
  }
}

async function noWayBack(page: Page, person: Account, paths: string[], secret: string) {
  await logIn(page, person)
  for (const path of paths) {
    await page.goto(path)
    await expect(page.getByText(secret).first()).toBeVisible()
  }
  await logOut(page)
  for (let i = 0; i < paths.length + 1; i++) {
    await page.goBack({ waitUntil: 'commit' }).catch(() => null)
    await page.waitForTimeout(300)
    expect(await page.content()).not.toContain(secret)
    await expect(page).toHaveURL(/\/login|about:blank/)
  }
}

test('no way back to a page of the bank or an exam after the logout', async ({}, testInfo) => {
  const { subject, question, questionText, exam } = base.own
  const pages = (area: string) => [
    `/${area}/question-bank/${subject}`, `/${area}/question-bank/${subject}/questions/${question}`, `/${area}/exams/${exam}`, `/${area}/exams/${exam}/preview`,
  ]
  await withMemory(testInfo, (page) => noWayBack(page, TEACHER, pages('teacher'), questionText))
  await withMemory(testInfo, (page) => noWayBack(page, ADMIN, pages('admin'), questionText))
  // Released, so the page has the correct answers
  const { person, exam: over } = await prepare(testInfo, 1, { startsIn: -180, endsIn: -60 })
  await withMemory(testInfo, (page) => noWayBack(page, person, [`/exams/${over}`], TEXT))
})

test('another open tab shows no question after the logout', async ({ page, context }, testInfo) => {
  const { subject, exam, questionText } = base.own
  await logIn(page, TEACHER)
  const tabs = [await context.newPage(), await context.newPage()]
  await tabs[0].goto(`/teacher/question-bank/${subject}`)
  await tabs[1].goto(`/teacher/exams/${exam}/preview`)
  for (const tab of tabs) await expect(tab.getByText(questionText).first()).toBeVisible()
  await logOut(page)
  for (const tab of tabs) await expect(tab).toHaveURL(/\/login/, { timeout: 10_000 })

  const { person, exam: running } = await prepare(testInfo, 2)
  await logIn(page, person)
  const screen = await context.newPage()
  await start(screen, running)
  await logOut(page)
  await expect(screen.getByText(messages.auth.sessionExpired)).toBeVisible({ timeout: 10_000 })
  expect(await screen.content()).not.toContain(TEXT)
})

test('a second student on the same device gets nothing of the first one, and sends nothing for them', async ({ page, context }, testInfo) => {
  const { person, exam, studentId } = await prepare(testInfo, 3)
  const next = newPerson(testInfo, 4, 4)
  const { studentId: nextId } = await insertStudent(next, base)
  await logIn(page, person)
  await start(page, exam)
  await context.setOffline(true)
  await page.getByRole('radio').nth(2).check()
  await expect(page.locator('[data-save-state]')).toContainText('عددها: 1', { timeout: 20_000 })
  const { id: attemptId } = await db.examAttempt.findFirstOrThrow({ where: { studentId } })
  const kept = await stored(page)
  // Only IDs and numbers
  expect(kept.map(([key]) => key)).toEqual([`exam-choices:${attemptId}`])
  expect(kept[0][1]).toMatch(/^\[\["[0-9a-f-]{36}",3,\d+,\d+\]\]$/)
  // The session ends without a logout: the first student leaves the device
  await context.clearCookies()
  await page.close()
  await context.setOffline(false)

  const other = await context.newPage()
  await logIn(other, next)
  // The tab of the first student, opened again from the history
  await other.goto(`/exams/${exam}`)
  expect(await other.content()).not.toContain(TEXT)
  await start(other, exam)
  await expect(other.locator('input[type=radio]:checked')).toHaveCount(0)
  await other.getByRole('radio').first().check()
  await expect(other.locator('[data-save-state]')).toHaveText(`✓ ${t.saved}`, { timeout: 20_000 })
  await other.getByRole('button', { name: t.submit }).click()
  await other.getByRole('dialog').getByRole('button', { name: t.submit, exact: true }).click()
  await expect(other.getByText(RESULT_FROM)).toBeVisible()
  expect(await stored(other)).toEqual(kept)
  const answers = await db.examAnswer.findMany({ where: { examId: exam }, include: { attempt: true } })
  expect(answers.map((answer) => [answer.attempt.studentId, answer.optionKey !== null])).toEqual([[nextId, true]])

  // The first one logs in again: now the own choice is sent, and nothing stays
  await other.goto('/student/dashboard')
  await logOut(other)
  await logIn(other, person)
  await other.goto(`/exams/${exam}/attempt`)
  await expect(other.locator('[data-save-state]')).toHaveText(`✓ ${t.saved}`, { timeout: 20_000 })
  await expect.poll(() => db.examAnswer.count({ where: { attemptId } })).toBe(1)
  expect(await stored(other)).toEqual([])
})
