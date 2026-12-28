import { readFileSync } from 'node:fs'
import { chromium, expect, type BrowserContext, type Page } from '@playwright/test'
import { fillText } from '../../src/lib/i18n'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertClass, insertQuestion, insertStudent, newPerson } from './db'
import { PORT } from './env'
import { expectNoSidewaysScroll } from './lecture-checks'
import { test as base } from './test'

// The whole way of the ready results (results-publishing, task 16). What is left of them after a logout and what the
// site sends outside are also in ready-results-secrecy.spec.ts, which runs in Chromium

const texts = messages.readyResults
const LIST = '/admin/ready-results'
const PAGE_ONE = fillText(texts.pageOf, { number: 1, count: 1 })

/** Blocks every address outside the site, and writes it down */
async function guard(context: BrowserContext, site: string): Promise<string[]> {
  const outside: string[] = []
  await context.route((url) => url.protocol.startsWith('http') && url.origin !== new URL(site).origin, (route) => {
    outside.push(route.request().url())
    return route.abort()
  })
  return outside
}
/** No test may reach another site. One that expects a request empties the list */
const test = base.extend<{ outside: string[] }>({
  outside: [async ({ context, baseURL }, use) => {
    const outside = await guard(context, baseURL!)
    await use(outside)
    expect(outside, 'requests to another site').toEqual([])
  }, { auto: true }],
})

let ids: Awaited<ReturnType<typeof insertClass>>
let exam: string
let otherClass: string
test.beforeAll(async ({}, testInfo) => {
  ids = await insertClass(testInfo, 21)
  exam = `${LIST}/${ids.readyExam}`
  // A second class of the same subject, whose student did not take the exam
  const { academicYearId } = await db.class.findUniqueOrThrow({ where: { id: ids.klass } })
  otherClass = (await db.class.create({ data: { name: `${ids.className} ب`, academicYearId, studyYear: 1 } })).id
  await db.classSubject.create({
    data: { classId: otherClass, offeringId: ids.offering, subjectId: ids.subject, semester: 'FIRST', createdAt: new Date() },
  })
  await insertStudent(newPerson(testInfo, 21, testInfo.workerIndex), { klass: otherClass, offering: ids.offering })
})
test.afterAll(() => db.$disconnect())

const nameNow = async () => (await db.user.findUniqueOrThrow({ where: { id: ids.student } })).fullName
const rename = (fullName: string) => db.user.update({ where: { id: ids.student }, data: { fullName } })
/** So long that the address of WhatsApp would pass 2,000 characters */
const longName = () => `${'عبد الرحمن '.repeat(20)}${ids.studentName}`

/** The message of 3.1 and 3.2, written here a second time */
const messageFor = (name: string) =>
  [
    'السلام عليكم ورحمة الله وبركاته', '', `الصف: ${ids.className}`, `المادة: ${ids.subjectName}`, 'الامتحان: امتحان نصفي', '',
    'أسماء من حصل على العلامة الكاملة:', `1. ${name}`, '', 'بارك الله فيكم',
  ].map((line) => (line ? `\u200F${line}` : line)).join('\n')

const preview = (page: Page) => page.locator('article p[dir="rtl"]')
/** Every sign of the message, and its lines as they are seen. innerText of Firefox leaves out the signs of direction */
async function showsMessage(page: Page, name: string) {
  const message = messageFor(name)
  await expect.poll(() => preview(page).evaluate((node) => node.textContent)).toBe(message)
  const lines = (text: string) => text.replaceAll('\u200F', '')
  expect(lines(await preview(page).innerText())).toBe(lines(message))
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** The share and copy buttons of the message, and not those of the file */
const inMessage = (page: Page) => page.locator('article details')
const fileSection = (page: Page) => page.locator('article section').filter({ hasText: texts.answersFile })

async function openMessage(page: Page) {
  await page.goto(`${exam}?class=${ids.klass}`)
  await page.getByText(texts.openFull).click()
  await expect(preview(page)).toBeVisible()
}
const fileIsShown = (page: Page) => expect(page.getByRole('img', { name: PAGE_ONE })).toBeVisible({ timeout: 20_000 })

/** What the user would paste now */
async function pasted(page: Page) {
  await page.evaluate(() => {
    const field = document.createElement('textarea')
    field.id = 'paste'
    document.querySelector('main')!.append(field)
  })
  await page.locator('#paste').focus()
  await page.keyboard.press('ControlOrMeta+V')
  await expect(page.locator('#paste')).not.toHaveValue('')
  return page.locator('#paste').inputValue()
}

type Call = { keys: string[]; text?: string; file?: [string, string, string]; active: boolean }
/** A share window that writes down what it gets. `closed`: the user closes it. `none`: the browser has none */
async function shareWindow(page: Page, kind: 'sends' | 'closed' | 'none') {
  await page.addInitScript((kind) => {
    const calls: unknown[] = []
    Object.assign(window, { calls })
    const share = async (data: ShareData) => {
      const file = data.files?.[0]
      const active = navigator.userActivation?.isActive ?? true
      calls.push({
        keys: Object.keys(data), text: data.text, active,
        file: file && [file.name, file.type, await file.slice(0, 5).text()],
      })
      if (kind === 'closed') throw new DOMException('closed', 'AbortError')
    }
    Object.defineProperty(navigator, 'share', { value: kind === 'none' ? undefined : share })
    Object.defineProperty(navigator, 'canShare', { value: kind === 'none' ? undefined : () => true })
  }, kind)
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls: Call[] }).calls)

test('the dashboard, the list and its filters', async ({ page }) => {
  await logIn(page, ADMIN)
  await page.getByRole('main').getByRole('link', { name: texts.title }).click()
  await expect(page).toHaveURL(LIST)

  const choose = (label: string, value: string) => page.getByLabel(label, { exact: true }).selectOption(value)
  await choose(texts.message.className, ids.klass)
  await choose(texts.message.subject, ids.subject)
  await choose(texts.message.exam, 'MIDTERM')
  await button(page, texts.filter).click()
  await expect(page).toHaveURL(new RegExp(`class=${ids.klass}&subject=${ids.subject}&exam=MIDTERM`))
  await expect(page.locator('article')).toHaveCount(1)
  await expect(page.getByRole('heading', { name: ids.subjectName })).toBeVisible()
  // Only this class, already open
  await showsMessage(page, await nameNow())
  await expect(page.getByRole('link', { name: texts.openAnswers })).toBeVisible()
  await expectNoSidewaysScroll(page)

  await choose(texts.message.exam, 'FINAL')
  await button(page, texts.filter).click()
  await expect(page.getByText(texts.noneFound)).toBeVisible()
  await expect(page.locator('article')).toHaveCount(0)

  await page.goto(`${LIST}?subject=${ids.subject}`)
  const row = page.locator('article li').filter({ hasText: `${ids.className} ب` })
  await expect(row.getByText(texts.noFullMarks)).toBeVisible()
  await expect(row.getByRole('button')).toHaveCount(0)
  await expect(row.getByRole('link')).toHaveCount(0)
  await expect(page.locator('article li')).toHaveCount(2)
  await expectNoSidewaysScroll(page)
})

test('a short message is copied exactly, and goes to WhatsApp only with a tap', async ({ page, context, browserName, outside }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await logIn(page, ADMIN)
  await openMessage(page)
  const message = messageFor(await nameNow())
  expect(await preview(page).textContent()).toBe(message)
  expect(await page.evaluate(() => [isSecureContext, Boolean(navigator.clipboard)])).toEqual([true, true])
  await inMessage(page).getByRole('button', { name: texts.copy }).click()
  await expect(page.getByText(texts.copied)).toBeVisible()
  expect(await pasted(page)).toBe(message)

  const share = page.getByRole('link', { name: texts.share })
  await expect(share).toHaveAttribute('target', '_blank')
  await expect(share).toHaveAttribute('rel', 'noopener noreferrer')
  await share.hover()
  expect(outside).toEqual([])
  const [whatsApp] = await Promise.all([context.waitForEvent('page'), share.click()])
  await expect.poll(() => outside.length).toBeGreaterThan(0)
  await whatsApp.close()
  const sent = outside.splice(0).map((address) => new URL(address)).filter(({ pathname }) => pathname !== '/favicon.ico')
  expect(sent.map(({ origin, pathname, searchParams }) => [origin, pathname, searchParams.get('text')]))
    .toEqual([['https://wa.me', '/', message]])
  await expectNoSidewaysScroll(page)
})

test('copying without HTTPS, and a browser that refuses to copy', async ({ page, browserName }, testInfo) => {
  await logIn(page, ADMIN)
  const message = messageFor(await nameNow())
  const run = async (tab: Page) => {
    await openMessage(tab)
    expect(await tab.evaluate(() => Boolean(navigator.clipboard))).toBe(false)
    await inMessage(tab).getByRole('button', { name: texts.copy }).click()
    await expect(tab.getByText(texts.copied)).toBeVisible()
    expect(await pasted(tab)).toBe(message)
  }

  if (browserName === 'chromium') {
    // The site under a name that is not localhost, over http, as on a phone in the local network
    const site = `http://insecure.test:${PORT}`
    const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP insecure.test 127.0.0.1'] })
    try {
      const { viewport, extraHTTPHeaders } = testInfo.project.use
      const context = await browser.newContext({ baseURL: site, viewport, extraHTTPHeaders })
      const outside = await guard(context, site)
      // The browser does not keep a Secure cookie of a login over http
      const cookies = await page.context().cookies()
      await context.addCookies(cookies.map((cookie) => ({ ...cookie, domain: 'insecure.test', secure: false })))
      await run(await context.newPage())
      expect(outside).toEqual([])
    } finally {
      await browser.close()
    }
  } else {
    // Here the site runs behind HTTPS, so what a browser has without it is taken away
    const tab = await page.context().newPage()
    await tab.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
    await run(tab)
  }

  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    document.execCommand = () => false
  })
  await openMessage(page)
  await inMessage(page).getByRole('button', { name: texts.copy }).click()
  await expect(page.getByText(texts.copyFailed)).toBeVisible()
  expect((await page.evaluate(() => getSelection()!.toString())).trim()).toBe(message.trim())
})

for (const kind of ['sends', 'closed', 'none'] as const) {
  test(`a long message with a share window that ${kind === 'none' ? 'is missing' : kind}`, async ({ page }) => {
    const before = await nameNow()
    await rename(longName())
    try {
      await shareWindow(page, kind)
      await logIn(page, ADMIN)
      await openMessage(page)
      await expect(inMessage(page).getByRole('link')).toHaveCount(0)
      await inMessage(page).getByRole('button', { name: texts.share }).click()
      if (kind === 'none') await expect(page.getByText(texts.longCopied)).toBeVisible()
      else {
        await expect.poll(() => calls(page)).toEqual([{ keys: ['text'], text: messageFor(longName()), active: true }])
        await expect(inMessage(page).locator('div[role="status"]')).toHaveText('')
      }
      await expectNoSidewaysScroll(page)
    } finally {
      await rename(before)
    }
  })
}

const fileName = async () => {
  const { academicYear } = await db.offering.findUniqueOrThrow({ where: { id: ids.offering }, include: { academicYear: true } })
  const years = [academicYear.startDate, academicYear.endDate].map((day) => day.getUTCFullYear()).join('-')
  return `${ids.subjectName} - امتحان نصفي - ${years}.pdf`
}

async function download(page: Page, tap: () => Promise<void>) {
  const [saved] = await Promise.all([page.waitForEvent('download'), tap()])
  expect(saved.suggestedFilename()).toBe(await fileName())
  expect(readFileSync(await saved.path()).subarray(0, 5).toString()).toBe('%PDF-')
}

test('the file: its preview, its name, saving and sharing it', async ({ page }) => {
  await shareWindow(page, 'sends')
  await logIn(page, ADMIN)
  await page.goto(exam)
  await fileIsShown(page)
  const canvas = page.getByRole('img', { name: PAGE_ONE })
  await expect(canvas).toHaveAttribute('dir', 'ltr')
  // A picture with dark places on it, so the page was drawn
  await expect.poll(() => canvas.evaluate((node: HTMLCanvasElement) => {
    if (!node.width) return false
    const { data } = node.getContext('2d')!.getImageData(0, 0, node.width, node.height)
    return data.some((value, i) => i % 4 === 0 && value < 100 && data[i + 3] > 200)
  })).toBe(true)
  await expectNoSidewaysScroll(page)

  const file = fileSection(page)
  await download(page, () => file.getByRole('button', { name: texts.download }).click())
  await file.getByRole('button', { name: texts.share }).click()
  await expect.poll(() => calls(page))
    .toEqual([{ keys: ['files'], file: [await fileName(), 'application/pdf', '%PDF-'], active: true }])
  await expect(file.locator('div[role="status"]')).toHaveText('')
})

test('the file with a share window that is closed, or missing', async ({ page, context }) => {
  await logIn(page, ADMIN)
  const closed = await context.newPage()
  await shareWindow(closed, 'closed')
  await closed.goto(exam)
  await fileIsShown(closed)
  let saved = 0
  closed.on('download', () => saved++)
  await fileSection(closed).getByRole('button', { name: texts.share }).click()
  await expect.poll(async () => (await calls(closed)).length).toBe(1)
  await closed.waitForTimeout(500)
  expect(saved).toBe(0)
  await expect(fileSection(closed).locator('div[role="status"]')).toHaveText('')

  await shareWindow(page, 'none')
  await page.goto(exam)
  await fileIsShown(page)
  await download(page, () => fileSection(page).getByRole('button', { name: texts.share }).click())
  await expect(page.getByText(texts.downloaded)).toBeVisible()
})

test('a change while the page is open replaces the message, and then the file', async ({ page }) => {
  test.setTimeout(100_000) // It waits for the page to ask by itself
  await logIn(page, ADMIN)
  await openMessage(page)
  await fileIsShown(page)
  let files = 0
  page.on('request', (request) => { if (request.url().endsWith('/answers')) files++ })
  await expect(page.getByText(texts.replaced)).toHaveCount(0)

  const before = await nameNow()
  const renamed = `${before} الجديد`
  await rename(renamed)
  // The page asks by itself, within the 60 seconds of 5.3
  await expect(page.getByText(texts.replaced)).toBeVisible({ timeout: 60_000 })
  await showsMessage(page, renamed)
  expect(files).toBe(0)
  await rename(before)

  const questionId = await insertQuestion(ids.subject, ids.student, `سؤال أضيف ${ids.readyExam}`)
  await db.examQuestion.create({
    data: { examId: ids.readyExam, questionId, version: 1, position: 2, points: 1, addedAt: new Date() },
  })
  try {
    // As when admin comes back to the page
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect.poll(() => files).toBe(1)
    await fileIsShown(page)
  } finally {
    await db.examQuestion.updateMany({ where: { examId: ids.readyExam, questionId }, data: { state: 'REMOVED' } })
  }
})

test('the back button shows the list with the current names', async ({ page }) => {
  await logIn(page, ADMIN)
  await page.goto(`${LIST}?class=${ids.klass}`)
  const before = await nameNow()
  await expect(preview(page)).toContainText(before)
  await page.getByRole('link', { name: texts.openAnswers }).click()
  await fileIsShown(page)
  await rename(`${before} بعد الرجوع`)
  try {
    await page.goBack()
    await expect(page).toHaveURL(`${LIST}?class=${ids.klass}`)
    // Sooner than the next regular question, 30 seconds later
    await expect(preview(page)).toContainText(`${before} بعد الرجوع`, { timeout: 10_000 })
  } finally {
    await rename(before)
  }
})

test('after a logout in another tab there is nothing left, also with the back button', async ({ page, context, browserName }) => {
  test.skip(browserName === 'chromium', 'ready-results-secrecy.spec.ts has it')
  await logIn(page, ADMIN)
  await page.goto(`${LIST}?class=${ids.klass}`)
  await page.getByRole('link', { name: texts.openAnswers }).click()
  await fileIsShown(page)
  const other = await context.newPage()
  await other.goto(LIST)
  await other.getByRole('button', { name: messages.navigation.logout }).click()
  await expect(other).toHaveURL('/login')
  await expect(page).toHaveURL(/\/login/, { timeout: 10_000 })
  await page.goBack().catch(() => null)
  await page.waitForTimeout(1000)
  await expect(page.getByText(ids.studentName)).toHaveCount(0)
  await expect(page.locator('canvas')).toHaveCount(0)
})
