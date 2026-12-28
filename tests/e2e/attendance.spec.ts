import { expect, webkit, type Page, type TestInfo } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertCourse } from './db'
import { expectFocusVisible, expectNoSidewaysScroll, pressTab, ready } from './lecture-checks'
import { test } from './test'

// The recording page (spec 5, task 37). The mobile project is 360 × 640

const t = messages.lectures
const bulk = messages.bulk

test.afterAll(() => db.$disconnect())

/** A new subject with a lecture of today, and its teacher on the recording page */
async function open(page: Page, testInfo: TestInfo, number: number, options?: Parameters<typeof insertCourse>[3]) {
  const course = await insertCourse(testInfo, 10, number, options)
  const lecture = await course.lecture()
  await logIn(page, course.teacher)
  await page.goto(`/teacher/lectures/${lecture}`)
  await ready(saveButton(page))
  return { ...course, id: lecture, path: `/teacher/lectures/${lecture}` }
}

const bar = (page: Page) => page.locator('[data-save-bar]')
const saveButton = (page: Page) => bar(page).getByRole('button')
const choice = (page: Page, status: 'PRESENT' | 'LATE' | 'ABSENT', name: string) =>
  page.getByRole('button', { name: `${t.status[status]}: ${name}`, exact: true })
const restPresent = (page: Page) => page.getByRole('button', { name: t.action.restPresent })
const totals = (page: Page, present: number, absent: number, notRecorded: number, late = 0) =>
  expect(bar(page)).toContainText(`حاضر: ${present}، متأخر: ${late}، غائب: ${absent}، لم يُسجَّل: ${notRecorded}`)
const saved = (page: Page) => expect(bar(page).getByText(t.saved, { exact: true })).toBeVisible()
const notSaved = async (page: Page) => {
  await expect(bar(page).getByText(bulk.noAnswer)).toBeVisible()
  await expect(page.getByText(t.saved, { exact: true })).toHaveCount(0)
}

/** What the database has: the status of each student who has one, and how many values were ever saved */
async function stored(lectureId: string) {
  const rows = await db.attendance.findMany({
    where: { lectureId, status: { not: null } }, select: { status: true, student: { select: { fullName: true } } },
  })
  return {
    statuses: Object.fromEntries(rows.map((row) => [row.student.fullName, row.status])),
    values: await db.attendanceValue.count({ where: { lectureId } }),
  }
}

/** The requests that save */
function saves(page: Page) {
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/lectures/')) sent.push(request.postData()!)
  })
  return sent
}

test('a teacher records 40 students, 3 of them absent, with 5 taps', async ({ page }, testInfo) => {
  const { id, names } = await open(page, testInfo, 1, { students: 40 })
  await totals(page, 0, 0, 40)
  const absent = [names[4], names[17], names[39]]
  const place = () => choice(page, 'ABSENT', names[4]).evaluate((node) => {
    const { x, y } = node.getBoundingClientRect()
    return [Math.round(x), Math.round(y + window.scrollY)]
  })

  await restPresent(page).click() // 1
  const before = await place()
  for (const name of absent) await choice(page, 'ABSENT', name).click() // 2 to 4
  expect(await place(), 'the buttons stay where they were').toEqual(before)
  await totals(page, 37, 3, 0)
  await saveButton(page).click() // 5
  await saved(page)

  const { statuses, values } = await stored(id)
  expect(values).toBe(40)
  expect(Object.keys(statuses).filter((name) => statuses[name] === 'ABSENT').sort()).toEqual(absent)
  expect(Object.values(statuses).filter((status) => status === 'PRESENT')).toHaveLength(37)
  // What the page shows is what a new visit shows
  await page.reload()
  await totals(page, 37, 3, 0)
  await expect(choice(page, 'ABSENT', names[17])).toHaveAttribute('aria-pressed', 'true')
})

test('a student who came late has an own status, and the three buttons fit on the screen', async ({ page }, testInfo) => {
  const { id, names } = await open(page, testInfo, 14)
  await choice(page, 'ABSENT', names[0]).click()
  await choice(page, 'LATE', names[0]).click()
  await expect(choice(page, 'ABSENT', names[0])).toHaveAttribute('aria-pressed', 'false')
  await restPresent(page).click()
  await totals(page, 2, 0, 0, 1)
  for (const status of ['PRESENT', 'LATE', 'ABSENT'] as const) {
    const box = (await choice(page, status, names[0]).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
  await expectNoSidewaysScroll(page)
  await saveButton(page).click()
  await saved(page)
  await page.screenshot({ path: testInfo.outputPath('late.png') })
  expect((await stored(id)).statuses).toEqual({ [names[0]]: 'LATE', [names[1]]: 'PRESENT', [names[2]]: 'PRESENT' })
  await page.reload()
  await totals(page, 2, 0, 0, 1)
})

test('the bar stays on the screen at every scroll position and hides no student', async ({ page }, testInfo) => {
  const { names } = await open(page, testInfo, 2, { students: 40 })
  const check = async () => {
    const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
    for (let top = 0; top < end + 120; top += 120) {
      const found = await page.evaluate((y) => {
        window.scrollTo(0, y)
        const bar = document.querySelector('[data-save-bar]')!
        const button = bar.querySelector('button')!
        const nav = document.querySelector<HTMLElement>('[data-bottom-nav]')!
        const fixed = getComputedStyle(nav).position === 'fixed'
        const { x, y: from, width, height } = button.getBoundingClientRect()
        return {
          below: bar.getBoundingClientRect().bottom - (fixed ? nav.getBoundingClientRect().top : window.innerHeight),
          above: bar.getBoundingClientRect().top,
          free: button.contains(document.elementFromPoint(x + width / 2, from + height / 2)),
        }
      }, top)
      expect(found.below, `under the links at ${top}`).toBeLessThanOrEqual(1)
      expect(found.above, `above the screen at ${top}`).toBeGreaterThanOrEqual(0)
      expect(found.free, `the button is covered at ${top}`).toBe(true)
    }
    // At the end of the page the last student is above the bar
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const last = await page.getByRole('listitem').filter({ hasText: names.at(-1)! }).boundingBox()
    const box = await bar(page).boundingBox()
    expect(last!.y + last!.height).toBeLessThanOrEqual(box!.y + 1)
    await expectNoSidewaysScroll(page)
  }
  await check()
  // With the longest usual message too
  await choice(page, 'ABSENT', names[0]).click()
  await saveButton(page).click()
  await saved(page)
  await check()
})

test('the bar is above the links before scrolling, also below a very long title', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 10, 13, { students: 14 })
  await db.subject.update({ where: { id: course.subject }, data: { name: `${'مادة طويلة الاسم '.repeat(6)}${course.subject.slice(0, 8)}` } })
  await logIn(page, ADMIN)
  await page.goto(`/admin/lectures/${await course.lecture()}`)
  await ready(saveButton(page))
  const below = await page.evaluate(() => {
    const nav = document.querySelector<HTMLElement>('[data-bottom-nav]')!
    const end = getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : window.innerHeight
    return document.querySelector('[data-save-bar]')!.getBoundingClientRect().bottom - end
  })
  expect(below).toBeLessThanOrEqual(1)
})

test('with the keyboard the focus never goes behind the bar', async ({ page }, testInfo) => {
  const { names } = await open(page, testInfo, 3, { students: 14 })
  const walk = async () => {
    await restPresent(page).focus()
    await page.evaluate(() => window.scrollTo(0, 0))
    for (let i = 0; i < names.length * 2; i++) {
      await pressTab(page)
      await expectFocusVisible(page)
    }
  }
  await walk()
  // The bar is higher with a message
  await choice(page, 'ABSENT', names[0]).click()
  await saveButton(page).click()
  await saved(page)
  await walk()
  // The button of the bar is always on the screen, so the page does not move for it
  await page.evaluate(() => window.scrollTo(0, 0))
  await saveButton(page).focus()
  expect(await page.evaluate(() => window.scrollY), 'the page jumped').toBe(0)
})

test('without a connection nothing is saved, the choices stay, and the next try saves', async ({ page, context }, testInfo) => {
  const { id, names } = await open(page, testInfo, 4)
  await choice(page, 'ABSENT', names[1]).click()
  await context.setOffline(true)
  await saveButton(page).click()
  await notSaved(page)
  await expect(choice(page, 'ABSENT', names[1])).toHaveAttribute('aria-pressed', 'true')
  expect(await stored(id)).toEqual({ statuses: {}, values: 0 })

  await context.setOffline(false)
  await saveButton(page).click()
  await saved(page)
  expect(await stored(id)).toEqual({ statuses: { [names[1]]: 'ABSENT' }, values: 1 })
})

test('a lost answer: the second try says saved and changes nothing twice', async ({ page }, testInfo) => {
  const { id, names } = await open(page, testInfo, 5)
  await restPresent(page).click()
  // The server gets the request and saves, and the answer never arrives
  await page.route('**/api/lectures/**', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await saveButton(page).click()
  await notSaved(page)
  await totals(page, 3, 0, 0)
  expect((await stored(id)).values).toBe(3)

  await page.unroute('**/api/lectures/**')
  await saveButton(page).click()
  await saved(page)
  expect((await stored(id)).values).toBe(3)

  // The answer is lost again, and then the user takes the choice back: the page must send it
  await choice(page, 'ABSENT', names[0]).click()
  await page.route('**/api/lectures/**', async (route) => {
    await route.fetch()
    await route.abort()
  })
  await saveButton(page).click()
  await notSaved(page)
  await page.unroute('**/api/lectures/**')
  await choice(page, 'PRESENT', names[0]).click()
  await saveButton(page).click()
  await saved(page)
  expect((await stored(id)).statuses[names[0]]).toBe('PRESENT')
})

test('after 20 seconds without an answer the page says it was not saved', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  const { id, names } = await open(page, testInfo, 6)
  const sent = saves(page)
  await page.route('**/api/lectures/**', () => {}) // Never answered
  await choice(page, 'PRESENT', names[0]).click()
  const started = Date.now()
  await saveButton(page).click()
  await expect(saveButton(page)).toHaveText(messages.ui.pending)
  // `force`: Playwright would wait for a busy button to be ready again
  await saveButton(page).click({ force: true })
  // A choice during the wait stays
  await choice(page, 'ABSENT', names[2]).click()

  await expect(bar(page).getByText(bulk.noAnswer)).toBeVisible({ timeout: 40_000 })
  expect(Date.now() - started).toBeGreaterThan(19_000)
  expect(sent).toHaveLength(1)
  await totals(page, 1, 1, 1)
  await notSaved(page)
  expect((await stored(id)).values).toBe(0)

  await page.unroute('**/api/lectures/**')
  await saveButton(page).click()
  await saved(page)
  expect((await stored(id)).statuses).toEqual({ [names[0]]: 'PRESENT', [names[2]]: 'ABSENT' })
})

test('two fast taps send one request', async ({ page }, testInfo) => {
  const { id } = await open(page, testInfo, 7)
  const sent = saves(page)
  await restPresent(page).click()
  await saveButton(page).dblclick()
  await saved(page)
  expect(sent).toHaveLength(1)
  expect((await stored(id)).values).toBe(3)
})

test('two people: a conflict is shown, nothing is overwritten, and admin closes the warning with the keyboard', async ({ page, browser }, testInfo) => {
  const { id, names, lateName } = await open(page, testInfo, 8, { late: true })
  const context = await browser.newContext()
  const admin = await context.newPage()
  await logIn(admin, ADMIN)
  await admin.goto(`/admin/lectures/${id}`)
  await ready(saveButton(admin))

  // Different students: both stay
  await choice(admin, 'ABSENT', names[0]).click()
  await saveButton(admin).click()
  await saved(admin)
  await choice(page, 'PRESENT', names[1]).click()
  await saveButton(page).click()
  await saved(page)
  expect((await stored(id)).statuses).toEqual({ [names[0]]: 'ABSENT', [names[1]]: 'PRESENT' })

  // The answer brought what admin saved
  await expect(choice(page, 'ABSENT', names[0])).toHaveAttribute('aria-pressed', 'true')

  // The same student, whom the teacher's page still shows without a status
  await choice(admin, 'ABSENT', names[2]).click()
  await saveButton(admin).click()
  await saved(admin)
  await choice(page, 'PRESENT', names[2]).click()
  await choice(page, 'PRESENT', names[0]).click()
  await saveButton(page).click()
  await expect(bar(page).getByText(t.conflict)).toBeVisible()
  await expect(bar(page)).toContainText(`${names[2]}: ${t.status.ABSENT}`)
  await expect(choice(page, 'PRESENT', names[2])).toHaveAttribute('aria-pressed', 'true')
  // Nothing at all was saved
  expect((await stored(id)).statuses).toEqual({ [names[0]]: 'ABSENT', [names[1]]: 'PRESENT', [names[2]]: 'ABSENT' })
  await expectNoSidewaysScroll(page)
  await saveButton(page).click()
  await saved(page)
  expect((await stored(id)).statuses).toEqual({ [names[0]]: 'PRESENT', [names[1]]: 'PRESENT', [names[2]]: 'PRESENT' })

  // A student who joined later is in the second list of admin, with a warning
  await choice(admin, 'PRESENT', lateName).click()
  await saveButton(admin).focus()
  await admin.keyboard.press('Enter')
  const dialog = admin.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: messages.ui.cancel })).toBeFocused()
  await admin.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(saveButton(admin)).toBeFocused()
  await expect(choice(admin, 'PRESENT', lateName)).toHaveAttribute('aria-pressed', 'true')
  await expect(admin.getByText(t.saved, { exact: true })).toHaveCount(0)
  expect((await stored(id)).statuses[lateName]).toBeUndefined()

  await saveButton(admin).click()
  await dialog.getByRole('button', { name: messages.warning.continue }).click()
  await saved(admin)
  expect((await stored(id)).statuses[lateName]).toBe('PRESENT')
  await context.close()
})

test('search and class filter keep the choices', async ({ page }, testInfo) => {
  const { names } = await open(page, testInfo, 9)
  await choice(page, 'ABSENT', names[0]).click()
  const search = page.getByLabel(t.new.search)
  await search.fill(names[1])
  await expect(choice(page, 'ABSENT', names[0])).toHaveCount(0)
  // Only the shown students
  await restPresent(page).click()
  await totals(page, 1, 1, 1)
  await search.fill('')
  await expect(choice(page, 'ABSENT', names[0])).toHaveAttribute('aria-pressed', 'true')
  // A second tap takes the choice back
  await choice(page, 'ABSENT', names[0]).click()
  await totals(page, 1, 0, 2)
})

test('leaving with unsaved choices asks first: a link, the back button, reload and logout', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 10, 10)
  const id = await course.lecture()
  await logIn(page, course.teacher)
  await page.goto('/teacher/lectures')
  // By a click, so the back button has a page of the site to go to
  const toLecture = page.getByRole('link', { name: `${t.action.record}: ${course.subjectName}` })
  await ready(toLecture)
  await toLecture.click()
  await ready(saveButton(page))
  await choice(page, 'PRESENT', course.names[0]).click()

  const asked: string[] = []
  let answer = false
  page.on('dialog', (dialog) => {
    asked.push(dialog.type())
    return answer ? dialog.accept() : dialog.dismiss()
  })
  const stays = async (count: number) => {
    await expect.poll(() => asked.length).toBe(count)
    await expect(page).toHaveURL(`/teacher/lectures/${id}`)
    await expect(choice(page, 'PRESENT', course.names[0])).toHaveAttribute('aria-pressed', 'true')
  }

  const link = page.getByRole('link', { name: t.new.toMine })
  await link.click()
  await stays(1)
  const logout = page.getByRole('button', { name: messages.navigation.logout })
  await logout.click()
  await stays(2)
  await page.evaluate(() => location.reload())
  await stays(3)
  expect(asked[2]).toBe('beforeunload')
  let count = 3
  // Only where the browser has the Navigation API (7.12)
  if (await page.evaluate(() => 'navigation' in window)) {
    await choice(page, 'ABSENT', course.names[1]).click()
    await page.evaluate(() => history.back())
    await stays(++count)
  }

  answer = true
  await link.click()
  await expect(page).toHaveURL('/teacher/lectures')
  expect((await stored(id)).values).toBe(0)

  // Nothing unsaved: no question
  const before = asked.length
  await toLecture.click()
  await ready(saveButton(page))
  await link.click()
  await expect(page).toHaveURL('/teacher/lectures')
  expect(asked).toHaveLength(before)

  await toLecture.click()
  await ready(saveButton(page))
  await choice(page, 'PRESENT', course.names[0]).click()
  await logout.click()
  await expect(page).toHaveURL('/login')
  expect((await stored(id)).values).toBe(0)
})

test('an ended session: nothing is saved and the login page opens', async ({ page }, testInfo) => {
  const { id, teacherId, names } = await open(page, testInfo, 11)
  await choice(page, 'PRESENT', names[0]).click()
  await db.session.deleteMany({ where: { userId: teacherId } })
  // The browser asks, because the choice is not saved
  page.on('dialog', (dialog) => dialog.accept())
  await saveButton(page).click()
  await expect(page).toHaveURL('/login?expired=1')
  await expect(page.getByText(messages.auth.sessionExpired)).toBeVisible()
  expect((await stored(id)).values).toBe(0)
})

test('the recording page in WebKit', async ({ page: chrome, context: chromeContext, baseURL, viewport }, testInfo) => {
  const course = await insertCourse(testInfo, 10, 12, { students: 14 })
  const id = await course.lecture()
  const browser = await webkit.launch()
  try {
    const context = await browser.newContext({ baseURL, viewport, extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' } })
    const page = await context.newPage()
    // WebKit drops a Secure cookie over http://localhost, and the site is served over HTTPS. So it gets the session
    // of a login in Chromium
    await logIn(chrome, course.teacher)
    await context.addCookies((await chromeContext.cookies()).map((cookie) => ({ ...cookie, secure: false })))
    await page.goto(`/teacher/lectures/${id}`)
    await ready(saveButton(page))
    await restPresent(page).click()
    await choice(page, 'ABSENT', course.names[1]).click()
    await totals(page, 13, 1, 0)
    await expectNoSidewaysScroll(page)

    await context.setOffline(true)
    await saveButton(page).click()
    await notSaved(page)
    await context.setOffline(false)

    let asked = 0
    page.once('dialog', (dialog) => {
      asked++
      return dialog.dismiss()
    })
    await page.getByRole('link', { name: t.new.toMine }).click()
    await expect.poll(() => asked).toBe(1)
    await expect(page).toHaveURL(`/teacher/lectures/${id}`)

    await saveButton(page).click()
    await saved(page)
    expect((await stored(id)).values).toBe(14)

    // The focus on the button of the bar does not move the list
    await page.evaluate(() => window.scrollTo(0, 0))
    await saveButton(page).focus()
    expect(await page.evaluate(() => window.scrollY), 'the page jumped').toBe(0)
    // And a button of the list that gets the focus is not behind the bar
    for (const name of course.names) {
      await choice(page, 'PRESENT', name).focus()
      await expectFocusVisible(page)
    }
  } finally {
    await browser.close()
  }
})
