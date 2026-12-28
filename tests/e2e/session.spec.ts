import { chromium, expect, type BrowserContext, type Page, type TestInfo } from '@playwright/test'
import { logIn, messages, submitLogin, type Account } from './accounts'
import { db, insertAccount, insertClass, insertStudent, newPerson } from './db'
import { test } from './test'

// After a logout or another login in one tab, no other tab keeps or brings back a private page (foundation-auth, Logout Flow)

const GROUP = 23
const t = messages.session

test.describe.configure({ timeout: 120_000 })
test.afterAll(() => db.$disconnect())

type World = Awaited<ReturnType<typeof insertClass>>
let world: World
test.beforeAll(async ({}, testInfo) => { world = await insertClass(testInfo, GROUP) })

type Role = 'ADMIN' | 'TEACHER' | 'STUDENT'
/** A new person in the class and the offering of `world`. `number` is different in each call of this file */
async function newLogin(testInfo: TestInfo, number: number, role: Role): Promise<Account> {
  const person = newPerson(testInfo, GROUP, number, role)
  if (role === 'STUDENT') await insertStudent(person, world)
  else {
    const id = await insertAccount(person, role)
    if (role === 'TEACHER') {
      await db.teacherAssignment.create({
        data: { offeringId: world.offering, teacherId: id, startedById: id, startedOn: new Date('2026-09-01') },
      })
    }
  }
  return person
}

const ROLES = {
  ADMIN: ({ klass, offering, student }: World) => [
    '/admin/dashboard', '/admin/accounts', '/admin/classes', `/admin/classes/${klass}`, `/admin/students/${student}`,
    `/admin/students/${student}/attendance`, `/admin/offerings/${offering}`, '/admin/books', '/admin/grades/results',
  ],
  TEACHER: ({ offering }: World) => [
    '/teacher/dashboard', '/teacher/offerings', `/teacher/offerings/${offering}`, `/teacher/offerings/${offering}/activities`,
    `/teacher/offerings/${offering}/recitations`, '/teacher/lectures',
  ],
  STUDENT: ({ klass }: World) => [
    '/student/dashboard', '/student/classes', `/student/classes/${klass}`, '/student/subjects', '/student/attendance', '/student/grades',
  ],
}

const main = (page: Page) => page.getByRole('main')
const heading = (page: Page) => main(page).getByRole('heading', { level: 1 })

/** Like a click on a link: the page stays in the memory of the router */
async function go(page: Page, path: string) {
  await page.evaluate((to) => (window as unknown as { next: { router: { push(to: string): void } } }).next.router.push(to), path)
  await expect(page).toHaveURL(path)
  await expect(heading(page)).toBeVisible()
}

/** Only the pages themselves, so the request limit has no part in these tests */
const withoutPreloads = (context: BrowserContext) =>
  context.route('**/*', (route) => (route.request().headers()['next-router-prefetch'] ? route.abort() : route.fallback()))

/** A browser that lost the message of the other tab */
const deaf = (page: Page) => page.addInitScript(() => { Reflect.deleteProperty(window, 'BroadcastChannel') })

async function logOutElsewhere(context: BrowserContext, home: string) {
  const other = await context.newPage()
  await other.goto(home)
  await other.getByRole('button', { name: messages.navigation.logout }).click()
  await expect(other).toHaveURL('/login')
  return other
}

/** Goes back, and returns every heading that could be seen in the time after it */
const seenAfterBack = (page: Page) => page.evaluate(async () => {
  const seen: string[] = []
  history.back()
  const end = performance.now() + 700
  while (performance.now() < end) {
    await new Promise(requestAnimationFrame)
    const title = document.querySelector('main h1')
    if (title && getComputedStyle(title).visibility === 'visible') seen.push(title.textContent)
  }
  return seen
})

for (const [index, role] of (['ADMIN', 'TEACHER', 'STUDENT'] as const).entries()) {
  test(`after a logout in another tab, no page of ${role} stays open`, async ({ context }, testInfo) => {
    await withoutPreloads(context)
    const person = await newLogin(testInfo, index, role)
    const first = await context.newPage()
    await logIn(first, person)
    const tabs: Page[] = []
    for (const path of ROLES[role](world)) {
      const tab = await context.newPage()
      await tab.goto(path)
      await expect(heading(tab)).toBeVisible()
      tabs.push(tab)
    }
    await logOutElsewhere(context, person.home)
    for (const tab of tabs) await expect(tab).toHaveURL(/\/login/, { timeout: 15_000 })
  })

  test(`after a logout, the back button never shows a page of ${role} without an answer of the server`, async ({ page, context }, testInfo) => {
    await withoutPreloads(context)
    await deaf(page)
    const person = await newLogin(testInfo, 10 + index, role)
    await logIn(page, person)
    const paths = ROLES[role](world)
    const titles = [await heading(page).innerText()]
    for (const path of paths.slice(1)) {
      await go(page, path)
      titles.push(await heading(page).innerText())
    }

    // While the session is open, the page comes back after the answer
    await page.goBack()
    await expect(page).toHaveURL(paths.at(-2)!)
    await expect(heading(page)).toHaveText(titles.at(-2)!)
    await expect(heading(page)).toBeVisible()
    await go(page, paths.at(-1)!)

    await logOutElsewhere(context, person.home)
    // No answer: every page is in the document, but nobody can see it
    await context.route('**/api/session', (route) => route.abort())
    for (let i = paths.length - 2; i >= 0; i--) {
      const seen = await seenAfterBack(page)
      await expect(page).toHaveURL(paths[i])
      if (titles[i] !== titles[i + 1]) expect(seen).not.toContain(titles[i])
      expect(await page.locator('main h1').textContent()).toContain(titles[i])
      await expect(page.locator('main')).toBeHidden()
      await expect(page.getByText(t.unknown)).toBeVisible()
    }
    await context.unroute('**/api/session')
    await page.getByRole('button', { name: t.retry }).click()
    await expect(page).toHaveURL(/\/login/)
    for (let i = 1; i < paths.length; i++) {
      await page.goForward({ waitUntil: 'commit' })
      await expect(page).toHaveURL(/\/login/)
      await expect(page.locator('main h1')).toHaveText(messages.login.title)
    }
  })
}

test('someone else logs in in another tab: the page of the first person goes away', async ({ page, context }, testInfo) => {
  const [admin, teacher] = [await newLogin(testInfo, 20, 'ADMIN'), await newLogin(testInfo, 21, 'TEACHER')]
  await logIn(page, admin)
  await go(page, '/admin/accounts')
  // The session ended without a logout in this browser, for example by a login on another device
  await context.clearCookies()
  const other = await context.newPage()
  await logIn(other, teacher)
  await expect(page).toHaveURL(teacher.home, { timeout: 15_000 })
  await expect(heading(page)).toContainText(teacher.fullName)

  // The same without the message: the page is only in the memory of the router
  const silent = await context.newPage()
  await deaf(silent)
  await silent.goto('/teacher/offerings')
  await go(silent, '/teacher/lectures')
  await context.clearCookies()
  await logIn(other, admin)
  await silent.goBack()
  await expect(silent).toHaveURL(admin.home)
  await expect(heading(silent)).toContainText(admin.fullName)
})

test('unsaved work stays while the answer is not clear, and goes with the session', async ({ page, context }, testInfo) => {
  const person = await newLogin(testInfo, 22, 'TEACHER')
  await logIn(page, person)
  await page.goto(`/teacher/offerings/${world.offering}/activities`)
  const grade = main(page).locator('input[id^="activities-"]').first()
  await grade.click() // Without a click, the browser would never ask before leaving
  await grade.fill('5')
  // Playwright answers "stay" when the browser asks before leaving
  const asked: string[] = []
  page.on('dialog', (dialog) => { asked.push(dialog.type()); void dialog.dismiss() })

  // The other tab says "logout", but the server does not know about the session now
  let answers = 0
  const busy = [429, 503]
  await context.route('**/api/session', (route) => (answers < busy.length ? route.fulfill({ status: busy[answers++] }) : route.abort()))
  const other = await logOutElsewhere(context, person.home)
  await expect.poll(() => answers, { timeout: 15_000 }).toBe(2)
  await expect(grade).toHaveValue('5')
  await expect(grade).toBeVisible()

  await context.unroute('**/api/session')
  await expect(page).toHaveURL(/\/login/, { timeout: 30_000 })
  await expect(grade).toHaveCount(0)
  expect(asked).toEqual([])
  await other.close()
})

test('a logout loads the login as a new page', async ({ page }, testInfo) => {
  const person = await newLogin(testInfo, 23, 'ADMIN')
  await logIn(page, person)
  await go(page, '/admin/accounts')
  await page.evaluate(() => Object.assign(window, { old: true }))
  await page.getByRole('button', { name: messages.navigation.logout }).click()
  await expect(page).toHaveURL('/login')
  await expect.poll(() => page.evaluate(() => 'old' in window)).toBe(false)
  await expect(page.getByRole('button', { name: messages.login.submit })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/login/)
  // The login works at once
  await submitLogin(page, person)
  await expect(page).toHaveURL(person.home)
})

test('a page from the memory of the browser is covered until the answer, and keeps what was typed', async ({}, testInfo) => {
  test.skip(testInfo.project.name === 'webkit', 'Playwright cannot switch on the memory of WebKit')
  const person = await newLogin(testInfo, 28, 'ADMIN')
  // Playwright switches the memory of the back button off. Here it must be on
  const browser = await chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] })
  try {
    const { baseURL, viewport, extraHTTPHeaders } = testInfo.project.use
    const context = await browser.newContext({ baseURL, viewport, extraHTTPHeaders })
    const page = await context.newPage()
    await logIn(page, person)
    // Chromium does not keep a page with no-store here. Other browsers, and later versions, can
    await context.route('**/admin/accounts/create', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, headers: { ...response.headers(), 'cache-control': 'private, max-age=0' } })
    })
    /** Types, leaves the page and goes back. Returns why the browser did not keep the page, or null when it did */
    const leaveAndGoBack = async () => {
      await context.unroute('**/api/session')
      await page.goto('/admin/accounts/create')
      await page.getByLabel(messages.fields.phoneNumber).fill('0590000000')
      await page.evaluate(() => Object.assign(window, { old: true }))
      await page.goto('/admin/classes')
      await context.route('**/api/session', (route) => route.abort())
      await page.goBack({ waitUntil: 'commit' })
      return page.evaluate(() => {
        if ('old' in window) return null
        const [entry] = performance.getEntriesByType('navigation') as (PerformanceEntry & { notRestoredReasons?: { reasons?: { reason: string }[] } })[]
        return entry?.notRestoredReasons?.reasons?.map(({ reason }) => reason).join() || 'no reason given'
      })
    }
    let dropped = await leaveAndGoBack()
    // About one time in eight Chromium drops the page for a reason of its own, which it calls "masked". What a page does
    // wrong has a name, such as "unload-listener", and fails here at once
    for (let again = 0; dropped === 'masked' && again < 4; again++) dropped = await leaveAndGoBack()
    expect(dropped, 'why the browser did not keep the page').toBeNull()
    await expect(page.getByText(t.unknown)).toBeVisible()
    await expect(page.locator('main')).toBeHidden()
    await context.unroute('**/api/session')
    await page.getByRole('button', { name: t.retry }).click()
    await expect(page.getByLabel(messages.fields.phoneNumber)).toHaveValue('0590000000')
    await expect(page.getByLabel(messages.fields.phoneNumber)).toBeVisible()
  } finally {
    await browser.close()
  }
})
