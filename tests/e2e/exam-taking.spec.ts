import { chromium, expect, firefox, test, webkit, type Page, type TestInfo } from '@playwright/test'
import { logIn, messages, type Account } from './accounts'
import { db, insertClass, insertExam, insertStudent, newPerson } from './db'

// Only the risky parts of the exam screen (spec 7, design §14). The mobile project is 360 × 640

const t = messages.examTaking
const n = messages.examTakingNew

let base: Awaited<ReturnType<typeof insertClass>>

test.beforeAll(async ({}, testInfo) => {
  base = await insertClass(testInfo, 5)
})
test.afterAll(() => db.$disconnect())

type Settings = { questions?: number; text?: string; endsIn?: number }

/** A new student with a new exam of their subject. `number` is different in each test */
async function prepare(testInfo: TestInfo, number: number, { questions = 6, text = 'سؤال', endsIn }: Settings = {}) {
  const person = newPerson(testInfo, 5, number)
  const { studentId } = await insertStudent(person, base)
  const name = `شاشة ${testInfo.project.name} ${testInfo.repeatEachIndex} ${number}`
  const exam = await insertExam({
    offering: base.offering, subject: base.subject, addedBy: studentId, name, endsIn,
    texts: Array.from({ length: questions }, (_, i) => `${text} ${name} - ${i + 1}`),
  })
  return { person, studentId, exam }
}

const attemptOf = (examId: string) => db.examAttempt.findFirstOrThrow({ where: { examId } })
const savedIn = (examId: string) => db.examAnswer.count({ where: { examId } })

const radio = (page: Page, index = 0) => page.getByRole('radio').nth(index)
const saveState = (page: Page) => page.locator('[data-save-state]')
const saved = (page: Page) => expect(saveState(page)).toHaveText(`✓ ${t.saved}`, { timeout: 20_000 })
const next = (page: Page) => page.getByRole('button', { name: t.next, exact: true }).click()
const atQuestion = (page: Page, number: number, count: number) =>
  expect(page.getByRole('heading', { level: 2, name: `السؤال ${number} من ${count}` })).toBeVisible()
const inDialog = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true })

async function start(page: Page, examId: string) {
  await page.goto(`/exams/${examId}`)
  await page.getByRole('button', { name: t.start }).click()
  await inDialog(page, t.start).click()
  await expect(radio(page)).toBeVisible()
}

async function begin(page: Page, person: Account, examId: string) {
  await logIn(page, person)
  await start(page, examId)
}

async function submit(page: Page) {
  await page.getByRole('button', { name: t.submit }).click()
  await inDialog(page, t.submit).click()
}

test('without a connection, a closed tab, and the exam goes on', async ({ page, context }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 1)
  await begin(page, person, exam)
  await radio(page).check()
  await saved(page)

  await context.setOffline(true)
  for (let i = 0; i < 3; i++) {
    await next(page)
    await radio(page, i).check()
  }
  await expect(saveState(page)).toContainText('عددها: 3', { timeout: 20_000 })
  await atQuestion(page, 4, 6)
  expect(await savedIn(exam)).toBe(1)

  await page.close()
  await context.setOffline(false)
  const again = await context.newPage()
  await again.goto('/student/dashboard')
  await again.getByRole('link', { name: t.resume }).click()
  await atQuestion(again, 5, 6)
  await saved(again)
  expect(await savedIn(exam)).toBe(4)
  // 6.4: nothing stays on the device
  expect(await again.evaluate(() => Object.keys(localStorage))).toEqual([])
})

test('two tabs: only the one that was opened last saves', async ({ page, context }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 2)
  await begin(page, person, exam)
  await radio(page).check()
  await saved(page)

  const second = await context.newPage()
  await second.goto(`/exams/${exam}/attempt`)
  await expect(radio(second)).toBeVisible()

  await next(page)
  await radio(page, 2).check()
  await expect(page.getByText(t.otherPage)).toBeVisible()
  expect(await savedIn(exam)).toBe(1)

  await page.getByRole('button', { name: t.continueHere }).click()
  await saved(page)
  expect(await savedIn(exam)).toBe(2)
})

test('submitting without a connection', async ({ page, context }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 3)
  await begin(page, person, exam)
  await radio(page).check()
  await saved(page)

  await context.setOffline(true)
  await submit(page)
  await expect(page.getByText(t.submitFailed)).toBeVisible({ timeout: 30_000 })
  expect((await attemptOf(exam)).endKind).toBeNull()

  await context.setOffline(false)
  await inDialog(page, t.submit).click()
  await expect(page.getByText(t.resultLater)).toBeVisible()
  expect((await attemptOf(exam)).endKind).toBe('SUBMITTED')
})

test('the time ends without a connection', async ({ page, context }, testInfo) => {
  test.setTimeout(120_000)
  // The exam ends before the duration does
  const { person, exam } = await prepare(testInfo, 4, { endsIn: 40 })
  await begin(page, person, exam)
  await radio(page).check()
  await saved(page)

  await context.setOffline(true)
  await next(page)
  await radio(page).check()
  await expect(page.getByText(t.timeOver)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('radio')).toHaveCount(0)

  await context.setOffline(false)
  await expect(page.getByText('لم تصل قبل نهاية الوقت ولن تُحتسب. عددها: 1')).toBeVisible({ timeout: 20_000 })
  expect(await savedIn(exam)).toBe(1)
  expect((await attemptOf(exam)).endKind).toBeNull()
})

test('text of 200%', async ({ page, context }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 5)
  await logIn(page, person)
  // The text size setting of the browser. It also moves the breakpoints, unlike a size set on the page
  const cdp = await context.newCDPSession(page)
  await cdp.send('Page.enable')
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  // The elements that stick out, so a failure names them
  const fits = async (where: string) =>
    expect(await page.evaluate(() => [...document.body.querySelectorAll<HTMLElement>('*')]
      .filter((e) => e.checkVisibility() && !e.closest('.sr-only'))
      .filter((e) => e.getBoundingClientRect().left < -0.5 || e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5)
      .map((e) => `${e.tagName} ${Math.round(e.getBoundingClientRect().left)}..${Math.round(e.getBoundingClientRect().right)} ${e.className} ${e.textContent?.slice(0, 30)}`)
    ), where).toEqual([])

  await page.goto(`/exams/${exam}`)
  await fits('exam page')
  await page.getByRole('button', { name: t.start }).click()
  await expect(page.getByRole('dialog').getByText(t.rules)).toBeInViewport()
  await inDialog(page, t.start).click()
  await expect(radio(page)).toBeVisible()
  await fits('exam screen')
  // 15.6: the bar with the time does not stay over the question, when it takes much of the window
  if (testInfo.project.name === 'mobile') await expect(page.locator('[data-exam-bar]')).toHaveCSS('position', 'static')

  await radio(page).check()
  await saved(page)
  await page.getByRole('button', { name: t.submit }).click()
  await expect(page.getByRole('dialog').getByText(t.confirmSubmit)).toBeInViewport()
  await fits('submit dialog')
  await inDialog(page, t.submit).click()
  await expect(page.getByText(t.resultLater)).toBeVisible()
  await fits('submitted')
})

test('the first of 50 questions within 5 seconds at 1.6 Mbps', async ({ page, context }, testInfo) => {
  const long = 'ما حكم المسح على الخفين للمقيم والمسافر، وكم مدته لكل منهما، وما الدليل على ذلك من السنة النبوية الشريفة؟ '
  const { person, exam } = await prepare(testInfo, 6, { questions: 50, text: long.repeat(2) })
  await logIn(page, person)
  await page.goto(`/exams/${exam}`)

  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.clearBrowserCache')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000,
  })
  await page.getByRole('button', { name: t.start }).click()
  const from = Date.now()
  await inDialog(page, t.start).click()
  await expect(radio(page)).toBeVisible({ timeout: 15_000 })
  const took = Date.now() - from
  testInfo.annotations.push({ type: 'first question', description: `${took} ms` })
  console.log(`${testInfo.project.name}: first of 50 questions after ${took} ms`)
  expect(took).toBeLessThan(5000)
  await atQuestion(page, 1, 50)
})

/** A browser of its own, with the settings of the project */
function newContext(browser: Awaited<ReturnType<typeof chromium.launch>>, testInfo: TestInfo) {
  const { baseURL, viewport, extraHTTPHeaders } = testInfo.project.use
  return browser.newContext({ baseURL, viewport, extraHTTPHeaders })
}

test('the back button brings back no question', async ({}, testInfo) => {
  const { person, exam } = await prepare(testInfo, 7)
  // Playwright switches the memory of the back button off. Here it must be on
  const browser = await chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] })
  try {
    const page = await (await newContext(browser, testInfo)).newPage()
    await page.addInitScript(() => {
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) sessionStorage.setItem('kept', `${sessionStorage.getItem('kept') ?? ''}${location.pathname} `)
      })
    })
    await begin(page, person, exam)
    await radio(page).check()
    await saved(page)
    const requests: string[] = []
    page.on('request', (request) => requests.push(`${request.method()} ${new URL(request.url()).pathname}`))

    // Away while the exam runs, and back: the questions come from the server again
    await page.goto('/student/dashboard')
    requests.length = 0
    await page.goBack()
    // 6.5: the first question without an answer, and the saved one is still chosen
    await atQuestion(page, 2, 6)
    await page.getByRole('button', { name: t.previous }).click()
    await expect(radio(page)).toBeChecked()
    expect(requests.some((request) => /^POST \/api\/attempts\/.+\/page$/.test(request))).toBe(true)

    await submit(page)
    await expect(page.getByText(t.resultLater)).toBeVisible()
    await page.getByRole('link', { name: n.toExam }).click()
    await expect(page).toHaveURL(`/exams/${exam}`)
    await page.goBack()
    await expect(page.getByText(t.submitted).first()).toBeVisible()
    await expect(page.getByRole('radio')).toHaveCount(0)

    // Whether Chromium really kept a page, so we know what this test has shown
    const kept = await page.evaluate(() => sessionStorage.getItem('kept'))
    const why = await page.evaluate(() => JSON.stringify(
      (performance.getEntriesByType('navigation')[0] as PerformanceEntry & { notRestoredReasons?: unknown }).notRestoredReasons ?? null
    ))
    testInfo.annotations.push({ type: 'pageshow.persisted', description: kept ?? `no page was kept: ${why}` })
    console.log(`${testInfo.project.name}: pages kept for the back button: ${kept ?? 'none'} ${why}`)
  } finally {
    await browser.close()
  }
})

for (const [number, type] of [[8, webkit], [9, firefox]] as const) {
  test(`one exam in ${type.name()}`, async ({ page: chrome, context: chromeContext }, testInfo) => {
    const { person, exam } = await prepare(testInfo, number)
    const browser = await type.launch()
    try {
      const context = await newContext(browser, testInfo)
      const page = await context.newPage()
      if (type === webkit) {
        // WebKit drops a Secure cookie over http://localhost, and the site is served over HTTPS. So it gets the session
        // of a login in Chromium
        await logIn(chrome, person)
        await context.addCookies((await chromeContext.cookies()).map((cookie) => ({ ...cookie, secure: false })))
      } else {
        await logIn(page, person)
      }
      await start(page, exam)
      await radio(page).check()
      await saved(page)

      await context.setOffline(true)
      await next(page)
      await radio(page, 1).check()
      await expect(saveState(page)).toContainText('عددها: 1', { timeout: 20_000 })
      await context.setOffline(false)
      await saved(page)

      await submit(page)
      await expect(page.getByText(t.resultLater)).toBeVisible()
      expect(await savedIn(exam)).toBe(2)
      expect((await attemptOf(exam)).endKind).toBe('SUBMITTED')
    } finally {
      await browser.close()
    }
  })
}
