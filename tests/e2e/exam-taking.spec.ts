import { chromium, expect, firefox, webkit, type Page, type TestInfo } from '@playwright/test'
import { logIn, messages, OTHER_TEACHER, RESULT_FROM, submitLogin, TEACHER, WRONG_ID, type Account } from './accounts'
import { db, insertAccount, insertClass, insertExam, insertStudent, newPerson } from './db'
import { expectFocusVisible, expectNoSidewaysScroll, pressTab, ready } from './lecture-checks'
import { test } from './test'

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
  await expect(page.getByText(RESULT_FROM)).toBeVisible()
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

test('text of 200%', async ({ page, context, browserName }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 5)
  await logIn(page, person)
  if (browserName === 'chromium') {
    // The text size setting of the browser. It also moves the breakpoints, unlike a size set on the page
    const cdp = await context.newCDPSession(page)
    await cdp.send('Page.enable')
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  } else {
    // Only Chromium lets a test change that setting. The zoom of 200% in Safari is a page with half the width
    await page.setViewportSize({ width: 180, height: 320 })
  }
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
  if (testInfo.project.name !== 'desktop') await expect(page.locator('[data-exam-bar]')).toHaveCSS('position', 'static')

  await radio(page).check()
  await saved(page)
  await page.getByRole('button', { name: t.submit }).click()
  await expect(page.getByRole('dialog').getByText(t.confirmSubmit)).toBeInViewport()
  await fits('submit dialog')
  await inDialog(page, t.submit).click()
  await expect(page.getByText(RESULT_FROM)).toBeVisible()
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

  // 4.3: the time, the save state and the button stay on the screen while the student scrolls
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  if (testInfo.project.name === 'mobile') expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(50)
  for (const part of [page.getByRole('timer'), saveState(page), page.getByRole('button', { name: t.submit })]) {
    await expect(part).toBeInViewport({ ratio: 1 })
  }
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
    await expect(page.getByText(RESULT_FROM)).toBeVisible()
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
      await expect(page.getByText(RESULT_FROM)).toBeVisible()
      expect(await savedIn(exam)).toBe(2)
      expect((await attemptOf(exam)).endKind).toBe('SUBMITTED')
    } finally {
      await browser.close()
    }
  })
}

// ---------------------------------------------------------------- The whole way (task 27)

/** Every answer of the server to this browser, as UTF-8 */
function record(page: Page) {
  const bodies: Promise<string>[] = []
  page.on('response', (response) => {
    if (!response.url().includes('/_next/static/')) bodies.push(response.body().then(String, () => ''))
  })
  return bodies
}

/** What only released results have */
const SECRETS = ['correctKey', '"correct":', t.correctOne, 'نقاطك']

async function tabTo(page: Page, target: ReturnType<Page['locator']>, back = false) {
  for (let i = 0; i < 40; i++) {
    await pressTab(page, back)
    if (await target.evaluateAll((nodes) => nodes.includes(document.activeElement as HTMLElement))) return expectFocusVisible(page)
  }
  throw new Error(`Tab never reaches ${target}`)
}

test('a link without a session, the whole exam with the keyboard only, and the release', async ({ page }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 10, { questions: 2 })
  const intro = 'اكتب اسم كتاب درسته'
  await db.examIntroQuestion.create({
    data: {
      examId: exam, seriesId: crypto.randomUUID(), position: 1, type: 'OPEN', text: intro, boxes: [], required: true,
      createdAt: new Date(),
    },
  })
  const bodies = record(page)

  // 17.4: the login comes first, also after a wrong try, and then the exam
  await page.goto(`/exams/${exam}`)
  await expect(page).toHaveURL(`/login?exam=${exam}`)
  await submitLogin(page, person, WRONG_ID)
  await expect(page.getByText(messages.auth.invalidCredentials)).toBeVisible()
  await submitLogin(page, person)
  await expect(page).toHaveURL(`/exams/${exam}`)

  await page.goto('/student/exams')
  await expectNoSidewaysScroll(page)
  const card = page.locator(`main a[href="/exams/${exam}"]`)
  await tabTo(page, card)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(`/exams/${exam}`)
  const begin = page.getByRole('button', { name: t.start })
  await ready(begin)
  await expectNoSidewaysScroll(page)
  await tabTo(page, begin)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: messages.examIntroAnswers.title })).toBeFocused()
  const answer = page.getByRole('textbox', { name: new RegExp(intro) })
  await tabTo(page, answer)
  await page.keyboard.type('كتاب الطهارة')
  const go = page.getByRole('button', { name: messages.examIntroAnswers.continue })
  await tabTo(page, go)
  await page.keyboard.press('Enter')
  await expect(inDialog(page, t.back)).toBeFocused()
  await tabTo(page, inDialog(page, t.start), true)
  await page.keyboard.press('Enter')

  // 15.2: Tab reaches the options, the arrows choose
  await expect(radio(page)).toBeVisible()
  await ready(radio(page))
  await tabTo(page, page.getByRole('radio'))
  await page.keyboard.press('ArrowDown')
  await expect(radio(page, 1)).toBeChecked()
  await saved(page)
  await expectNoSidewaysScroll(page)
  await tabTo(page, page.getByRole('button', { name: t.next, exact: true }))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 2, name: 'السؤال 2 من 2' })).toBeFocused()
  await tabTo(page, page.getByRole('radio'))
  await page.keyboard.press('Space')
  await expect(radio(page)).toBeChecked()
  await saved(page)
  await tabTo(page, page.getByRole('button', { name: t.submit }), true)
  await page.keyboard.press('Enter')
  await expect(inDialog(page, t.back)).toBeFocused()
  await expectNoSidewaysScroll(page)
  await tabTo(page, inDialog(page, t.submit), true)
  await page.keyboard.press('Enter')
  await expect(page.getByText(RESULT_FROM)).toBeVisible()
  await expectNoSidewaysScroll(page)
  expect(await savedIn(exam)).toBe(2)

  // Before the release nothing says which answer is right
  for (const path of [`/exams/${exam}`, `/exams/${exam}/attempt`, '/student/exams', '/student/grades']) {
    for (const headers of [{}, { RSC: '1' }] as Record<string, string>[]) {
      bodies.push(page.request.get(path, { headers }).then((response) => response.text()))
    }
  }
  const before = (await Promise.all(bodies)).join('\n')
  expect(before).toContain('الخيار الثاني')
  for (const secret of SECRETS) expect(before.includes(secret), `"${secret}" before the release`).toBe(false)

  // The exam ends, and the results of a demo exam show
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000)
  await db.exam.update({ where: { id: exam }, data: { startsAt: ago(120), endsAt: ago(1) } })
  await page.goto('/student/exams')
  await tabTo(page, card)
  await page.keyboard.press('Enter')
  await expect(page.getByText(t.correctOne).first()).toBeVisible()
  await expect(page.getByText('نقاطك: 1 من 2')).toBeVisible()
  await expect(page.getByRole('button', { name: t.start })).toHaveCount(0)
  await expectNoSidewaysScroll(page)
})

test('a start without a connection keeps the answers before the exam, and a double tap starts once', async ({ page, context }, testInfo) => {
  const { person, exam } = await prepare(testInfo, 11)
  const intro = 'هل توافق على شروط الامتحان؟'
  await db.examIntroQuestion.create({
    data: {
      examId: exam, seriesId: crypto.randomUUID(), position: 1, type: 'CHECKBOXES', text: intro, boxes: ['أوافق'], required: true,
      createdAt: new Date(),
    },
  })
  await logIn(page, person)
  await page.goto(`/exams/${exam}`)
  const begin = page.getByRole('button', { name: t.start })
  await ready(begin)
  await begin.click()
  const agree = page.getByRole('checkbox', { name: 'أوافق' })
  await agree.check()
  await page.getByRole('button', { name: messages.examIntroAnswers.continue }).click()
  await context.setOffline(true)
  await inDialog(page, t.start).click()
  await expect(page.getByText(messages.connection.noAnswer)).toBeVisible()
  // The phone sleeps and wakes up, still without a connection. Then time for a reload, when something asked for one
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForTimeout(2000)
  await expect(agree).toBeChecked()
  expect(await db.examAttempt.count({ where: { examId: exam } })).toBe(0)

  // The connection is back: the page asks for its new state now, and keeps what was typed
  const refreshed = page.waitForResponse((r) => r.url().includes(`/exams/${exam}`) && r.request().headers().rsc === '1')
  await context.setOffline(false)
  await (await refreshed).finished()
  await expect(agree).toBeChecked()

  // A weak network: the phone says that it is online, and no request arrives
  await page.route('**/*', (route) => route.abort())
  await page.getByRole('button', { name: messages.examIntroAnswers.continue }).click()
  await inDialog(page, t.start).click()
  await expect(page.getByText(messages.connection.noAnswer)).toBeVisible()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  // Longer than the first two waits before the site is asked again
  await page.waitForTimeout(7000)
  expect(await page.evaluate(() => navigator.onLine)).toBe(true)
  await expect(agree).toBeChecked()
  expect(await db.examAttempt.count({ where: { examId: exam } })).toBe(0)

  await page.unroute('**/*')
  await page.getByRole('button', { name: messages.examIntroAnswers.continue }).click()
  await inDialog(page, t.start).dblclick()
  await expect(radio(page)).toBeVisible()
  expect(await db.examAttempt.count({ where: { examId: exam } })).toBe(1)
})

test('the address of an exam tells a person without a session nothing', async ({ page }, testInfo) => {
  const { exam } = await prepare(testInfo, 12)
  const unknown = crypto.randomUUID()
  const ask = async (id: string, headers: Record<string, string>) => {
    const first = await page.request.get(`/exams/${id}`, { headers, maxRedirects: 0 })
    const login = await page.request.get(`/exams/${id}`, { headers })
    // Only the ID and what is new in every answer may differ: the nonce, and the random keys that Next.js makes
    const same = (text: string) => text.replaceAll(id, 'ID')
      .replace(/nonce(\\?"?[=:]\\?"?)[^"\\ >]+/g, 'nonce').replace(/[\w-]{21}[vm](?=\\*")/g, 'KEY')
    return [first.status(), same(first.headers().location ?? ''), login.status(), same(await login.text())]
  }
  // 17.9: also for the program that makes the preview of a link
  for (const headers of [{}, { RSC: '1' }, { 'user-agent': 'WhatsApp/2.24' }] as Record<string, string>[]) {
    expect(await ask(exam, headers)).toEqual(await ask(unknown, headers))
  }
  // 17.5: only the address of an exam of this site leads on after the login
  const person = newPerson(testInfo, 5, 13)
  await insertAccount(person)
  await page.goto('/login?exam=https://evil.example')
  await submitLogin(page, person)
  await expect(page).toHaveURL(person.home)
  // A student of no class of the exam: the same answer as for an exam that does not exist
  for (const path of [`/exams/${exam}`, `/exams/${exam}/attempt`, `/exams/${unknown}`, `/exams/${unknown}/attempt`]) {
    await page.goto(path)
    await expect(page).toHaveURL('/403')
  }
})

test('the staff pages of a running exam, also with the ID for another teacher', async ({ page }) => {
  const { runningExam, student, exam: later } = base.own
  const paths = [
    `/teacher/exams/${runningExam}`, `/teacher/exams/${runningExam}/preview`, `/teacher/exams/${runningExam}/students/${student}`,
  ]
  await logIn(page, TEACHER)
  await page.goto(paths[0])
  // 17.2: the link to share is there only while the exam runs
  await expect(page.getByRole('button', { name: messages.examLink.copy })).toBeVisible()
  await expectNoSidewaysScroll(page)
  await page.goto(paths[2])
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expectNoSidewaysScroll(page)
  await page.goto(`/teacher/exams/${later}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: messages.examLink.copy })).toHaveCount(0)

  await page.context().clearCookies()
  await logIn(page, OTHER_TEACHER)
  for (const path of paths) {
    await page.goto(path)
    await expect(page).toHaveURL('/403')
  }
})
