import { readdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect, test } from '@playwright/test'
import { logIn, messages, OTHER_TEACHER } from './accounts'
import { db, insertAccount, insertClass, newPerson, today } from './db'
import { BOOK_ROUTES, CHANGE_ROUTES, destination, HEALTH_ROUTES, PAGES, pathOf, RESULT_ROUTES, SESSION_ROUTE, USERS, type Ids, type Who } from './pages'
import { watchResponses } from './secrets'

// A teacher that no other page or test names, so what appears of them came from the admin pages
let other: ReturnType<typeof newPerson>
let ids: Ids
let phoneNumbers: string[]

test.beforeAll(async ({}, testInfo) => {
  other = newPerson(testInfo, 2, testInfo.workerIndex, 'TEACHER')
  ids = { account: await insertAccount(other, 'TEACHER'), ...(await insertClass(testInfo, 2)) }
  phoneNumbers = (await db.user.findMany({ select: { phoneNumber: true } })).map((user) => user.phoneNumber)
})

test.afterAll(() => db.$disconnect())

test('every page of the site has a row in the table', () => {
  const app = 'src/app'
  const folders = readdirSync(app, { recursive: true, encoding: 'utf8' })
    // A route handler is checked like a page
    .filter((file) => /(^|\/)(page|route)\.[jt]sx?$/.test(file))
    .map((file) => (dirname(file) === '.' ? '' : dirname(file)))
    // (groups) are not part of the address
    .map((folder) => folder.split('/').filter((part) => !part.startsWith('(')).join('/'))
  const routes = [...CHANGE_ROUTES.map((route) => route.folder), ...BOOK_ROUTES, ...RESULT_ROUTES, SESSION_ROUTE, ...HEALTH_ROUTES]
  expect([...PAGES.map((row) => row.folder), ...routes].sort()).toEqual(folders.sort())
})

// This test asks for much more than a person does. Each session may make 120 requests in 10 seconds, so a new login
// comes before that
const PAGES_PER_LOGIN = 6

for (const who of ['visitor', 'ADMIN', 'TEACHER', 'STUDENT'] satisfies Who[]) {
  test(`what ${who} gets from every page`, async ({ page }) => {
    test.setTimeout(30_000 + PAGES.length * 3000) // The table grows with the site. Each check has its own limit
    const responses = watchResponses(page)

    for (const [index, row] of PAGES.entries()) {
      if (who !== 'visitor' && index % PAGES_PER_LOGIN === 0) {
        await page.context().clearCookies()
        await logIn(page, USERS[who])
      }
      await test.step(pathOf(row, ids), async () => {
        const path = pathOf(row, ids)
        const end = destination(row, who, ids)
        await page.goto(path)
        await expect(page).toHaveURL(end)

        const allowed = end === path
        const heading = page.getByRole('heading', { level: 1 })
        const title = typeof row.heading === 'function' ? row.heading(ids) : row.heading
        if (title) {
          await expect(heading.filter({ hasText: title })).toHaveCount(allowed ? 1 : 0)
        }
        if (end === '/403') await expect(page.getByText(messages.auth.forbidden)).toBeVisible()

        // What the server really sends: the page itself, and what a click on a link would load
        const headers: Record<string, string>[] = [{}, { RSC: '1' }]
        for (const extra of headers) {
          const response = await page.request.get(path, { headers: extra })
          expect(response.status(), 'refused by the limit, so nothing was checked').not.toBe(429)
          const body = await response.text()
          if (who !== 'ADMIN') {
            const leaked = [other.fullName, ids.className, ids.subjectName, ids.studentName, ids.questionText, ...phoneNumbers].filter((value) => body.includes(value))
            expect(leaked, 'data that only admin may see').toEqual([])
          }
          if (who === 'STUDENT' || who === 'visitor') expect(body, 'a question of the teacher').not.toContain(ids.own.questionText)
          const hmacs = await db.user.findMany({ select: { idNumberHmac: true } })
          expect(hmacs.filter(({ idNumberHmac }) => body.includes(idNumberHmac)).length, 'an HMAC').toBe(0)
          const idNumbers = [other, ...Object.values(USERS)].map((user) => user.idNumber)
          expect(idNumbers.filter((idNumber) => body.includes(idNumber)), 'a full ID number').toEqual([])
        }
        // Refused on the server, not by a script in the browser
        if (!allowed) {
          const first = await page.request.get(path, { maxRedirects: 0 })
          expect(first.status()).toBe(307)
        }
      })
    }

    // Nobody reads the answer of a page loaded in advance that the limit refused. It ends when the browser leaves the page
    await page.goto('about:blank')
    await responses.check([other, ...Object.values(USERS)].map((user) => user.idNumber))
  })
}

test('admin sees the other account, only with a masked ID number', async ({ page }) => {
  await logIn(page, USERS.ADMIN)
  // The checks above would pass too if the other account were nowhere
  const edit = await page.request.get(`/admin/accounts/${ids.account}/edit`)
  const body = await edit.text()
  expect(body).toContain(other.fullName)
  expect(body).toContain(other.phoneNumber)
  expect(body).toContain(`****${other.idNumber.slice(-4)}`)

  // The second request of the test above really gets what a click on a link loads
  const click = await page.request.get(`/admin/accounts/${ids.account}/edit`, { headers: { RSC: '1' } })
  expect(click.headers()['content-type']).toContain('text/x-component')
  expect(await click.text()).toContain(other.fullName)
})

test('an ID in the address of another account gives nothing to a teacher or student', async ({ page }) => {
  const admin = await db.user.findFirstOrThrow({ where: { role: 'ADMIN' }, select: { id: true } })
  for (const who of ['TEACHER', 'STUDENT'] as const) {
    await page.context().clearCookies()
    await logIn(page, USERS[who])
    for (const account of [admin.id, ids.account, 'not-an-id']) {
      await page.goto(`/admin/accounts/${account}/edit`)
      await expect(page).toHaveURL('/403')
    }
  }
})

test('a teacher gets nothing with the ID of a lecture of another offering', async ({ page }) => {
  await logIn(page, USERS.TEACHER)
  await page.goto(`/teacher/lectures/${ids.foreignLecture}`)
  await expect(page).toHaveURL('/403')
  for (const extra of [{}, { RSC: '1' }] as Record<string, string>[]) {
    const body = await (await page.request.get(`/teacher/lectures/${ids.foreignLecture}`, { headers: extra })).text()
    expect([ids.subjectName, ids.studentName, ids.className].filter((value) => body.includes(value))).toEqual([])
  }
})

test('attendance is refused to a student and to a teacher of another offering', async ({ page, baseURL }) => {
  const { lecture, student } = ids.own
  const saved = () => db.attendance.findMany({ where: { lectureId: lecture } })
  for (const who of [USERS.STUDENT, OTHER_TEACHER]) {
    await page.context().clearCookies()
    await logIn(page, who)
    const response = await page.request.post(`/api/lectures/${lecture}/attendance`, {
      headers: { origin: baseURL! },
      // A request that the teacher of the lecture could send
      data: {
        lecture: { day: today(), start: '00:00', end: '23:59' },
        choices: [{ id: student, value: 'ABSENT', seen: [null] }],
        confirmed: [],
      },
    })
    expect(response.status()).toBe(403)
    expect(await response.json()).toEqual({ success: false, error: 'auth.actionForbidden' })
    expect(await saved()).toEqual([])
  }
})

test('a route that changes data cannot be opened, needs a login, and refuses other sites and the wrong role', async ({ page, baseURL }) => {
  for (const { folder, allow, wrong, method, data, id } of CHANGE_ROUTES) {
    const path = `/${folder.replace(/\[\w+\]/g, id?.(ids) ?? ids.account)}`
    const send = (origin: string) => page.request.fetch(path, { method, data, headers: { origin }, maxRedirects: 0 })
    await page.context().clearCookies()
    expect((await page.request.get(path)).status()).toBe(405)
    const visitor = await send(baseURL!)
    expect([visitor.status(), visitor.headers().location]).toEqual([307, '/login'])

    await logIn(page, USERS[wrong])
    expect((await send(baseURL!)).status()).toBe(403)
    await page.context().clearCookies()
    await logIn(page, USERS[allow])
    expect((await send('https://evil.example')).status()).toBe(403)
    const own = await send(baseURL!)
    expect(own.status()).toBe(200)
    expect(own.headers()['cache-control']).toContain('no-store')
  }
})
