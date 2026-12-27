import { chromium, expect, test, type Page, type TestInfo } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertClass } from './db'

// What a browser still has of the ready results after a logout (results-publishing 6.6), and what leaves the site (3.3, 3.12)

const texts = messages.readyResults
const LIST = '/admin/ready-results'
let ids: Awaited<ReturnType<typeof insertClass>>
let exam: string
test.beforeAll(async ({}, testInfo) => {
  ids = await insertClass(testInfo, 9)
  exam = `${LIST}/${ids.readyExam}`
})
test.afterAll(() => db.$disconnect())

const logOut = async (page: Page) => {
  await page.getByRole('button', { name: messages.navigation.logout }).click()
  await expect(page).toHaveURL('/login')
}
/** The list with this class, and from there the exam with its file, by clicks inside the site */
async function openBoth(page: Page) {
  await page.goto(`${LIST}?class=${ids.klass}`)
  await expect(page.getByText(ids.studentName)).toBeVisible()
  await page.getByRole('link', { name: texts.openAnswers }).click()
  await expect(page).toHaveURL(`${exam}?class=${ids.klass}`)
  await expect(page.getByRole('img', { name: 'صفحة 1 من 1' })).toBeVisible({ timeout: 20_000 })
}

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

test('no way back to the names or the file after the logout, not even for a moment', async ({}, testInfo) => {
  await withMemory(testInfo, async (page) => {
    // Everything that this tab shows from now on, looked at in every frame
    let seen: string[] = []
    await page.exposeBinding('report', (_, what: string) => { seen.push(what) })
    await page.addInitScript(([name, picture]) => {
      const look = () => {
        const { report } = window as unknown as { report: (what: string) => void }
        if (document.body?.innerText.includes(name)) report(`the name at ${location.pathname}`)
        if (document.querySelector(picture)) report(`the file at ${location.pathname}`)
        requestAnimationFrame(look)
      }
      look()
    }, [ids.studentName, 'main canvas'])

    await logIn(page, ADMIN)
    await openBoth(page)
    await page.goBack()
    await expect(page.getByText(ids.studentName)).toBeVisible()
    await page.goForward()
    await expect(page.getByRole('img', { name: 'صفحة 1 من 1' })).toBeVisible({ timeout: 20_000 })
    expect(new Set(seen.map((what) => what.split(' at ')[0]))).toEqual(new Set(['the name', 'the file']))
    await logOut(page)
    seen = []
    for (let i = 0; i < 5; i++) {
      await page.goBack({ waitUntil: 'commit' }).catch(() => null)
      await page.waitForTimeout(400)
    }
    await page.goto(exam)
    await expect(page).toHaveURL('/login')
    expect(seen).toEqual([])
  })
})

test('another open tab loses the names and the file after the logout, and nothing is kept in the browser', async ({ page, context }) => {
  await logIn(page, ADMIN)
  const [list, file] = [await context.newPage(), await context.newPage()]
  await list.goto(`${LIST}?class=${ids.klass}`)
  await openBoth(file)
  const kept = await file.evaluate(async () => ({
    storage: [...Object.entries(localStorage), ...Object.entries(sessionStorage)].map(([key]) => key),
    caches: await caches.keys(), databases: await indexedDB.databases(), workers: (await navigator.serviceWorker?.getRegistrations())?.length ?? 0,
  }))
  expect(kept).toEqual({ storage: [], caches: [], databases: [], workers: 0 })
  await logOut(page)
  for (const tab of [list, file]) {
    await expect(tab).toHaveURL(/\/login/, { timeout: 10_000 })
    await expect(tab.getByText(ids.studentName)).toHaveCount(0)
  }
})

test('the site itself sends nothing outside, and the link has only the message', async ({ page, context, baseURL }) => {
  const { phoneNumber, idNumberLast4 } = await db.user.findUniqueOrThrow({ where: { id: ids.student } })
  const outside: string[] = []
  await context.route((url) => url.origin !== new URL(baseURL!).origin && url.protocol.startsWith('http'), async (route) => {
    outside.push(route.request().url())
    expect(route.request().headers().referer).toBeUndefined()
    await route.fulfill({ body: 'WhatsApp' })
  })
  await logIn(page, ADMIN)
  await openBoth(page)
  await page.getByText(texts.openFull).click()
  const share = page.getByRole('link', { name: texts.share })
  await share.hover()
  await page.waitForTimeout(500)
  expect(outside).toEqual([])

  const [window] = await Promise.all([context.waitForEvent('page'), share.click()])
  await window.waitForLoadState()
  expect(outside.filter((address) => !address.endsWith('/favicon.ico'))).toHaveLength(1)
  expect(await window.evaluate(() => [window.opener, document.referrer])).toEqual([null, ''])
  const { origin, pathname, searchParams } = new URL(outside[0])
  expect([origin, pathname, [...searchParams.keys()]]).toEqual(['https://wa.me', '/', ['text']])
  const message = searchParams.get('text')!
  expect(message).toContain(ids.studentName)
  for (const secret of [phoneNumber, phoneNumber.slice(1), idNumberLast4, 'http', new URL(baseURL!).host, ids.readyExam, ids.klass]) {
    // The name of a test account has a number of its own
    expect([secret, message.replace(ids.studentName, '').includes(secret)]).toEqual([secret, false])
  }
})
