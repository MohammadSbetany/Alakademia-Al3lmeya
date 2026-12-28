import { expect, type Page } from '@playwright/test'
import {
  ADMIN,
  logIn,
  messages,
  OTHER_TEACHER,
  STUDENT,
  submitLogin,
  TEACHER,
  WRONG_ID,
} from './accounts'
import { db, insertAccount, newPerson } from './db'
import { test } from './test'

test.afterAll(() => db.$disconnect())

// Only in <main>: Next.js has its own alert outside it, which reads out the title of a new page
const alert = (page: Page) => page.getByRole('main').getByRole('alert').filter({ hasText: /./ })

const logoutButton = (page: Page) => page.getByRole('button', { name: messages.navigation.logout })
const sessionCookie = async (page: Page) =>
  (await page.context().cookies()).find(({ name }) => name === 'session')

const sessionDays = async (page: Page) => {
  const cookie = (await sessionCookie(page))!
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' })
  return Math.round((cookie.expires - Date.now() / 1000) / (24 * 60 * 60))
}

for (const [role, who] of Object.entries({ admin: ADMIN, teacher: TEACHER, student: STUDENT })) {
  test(`${role} logs in, reaches the dashboard and logs out`, async ({ page }) => {
    await logIn(page, who)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`${messages.dashboard.welcome} ${who.fullName}`)
    expect(await sessionDays(page)).toBe(1)

    await page.goto('/login')
    await expect(page).toHaveURL(who.home)

    const old = (await sessionCookie(page))!
    await logoutButton(page).click()
    await expect(page).toHaveURL('/login')
    expect(await sessionCookie(page)).toBeUndefined()
    await expect(alert(page)).toHaveCount(0)

    await page.goto(who.home)
    await expect(page).toHaveURL('/login')

    // The session is gone on the server, not only the cookie in the browser
    await page.context().addCookies([old])
    await page.goto(who.home)
    await expect(page).toHaveURL('/login?expired=1')
  })
}

test('the Back button after logout does not show the dashboard again', async ({ page }) => {
  await logIn(page, STUDENT)
  // Gives the history an earlier page of the user to go back to
  await page.goto('/403')
  await page.goto(STUDENT.home)
  await logoutButton(page).click()
  await expect(page).toHaveURL('/login')

  await page.goBack()
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByText(STUDENT.fullName)).toHaveCount(0)
})

test('the page for a role that is not allowed has a logout button too', async ({ page }) => {
  await logIn(page, TEACHER)
  await page.goto(ADMIN.home)
  await expect(page).toHaveURL('/403')

  await logoutButton(page).click()
  await expect(page).toHaveURL('/login')
  await page.goto(TEACHER.home)
  await expect(page).toHaveURL('/login')
})

test('"remember me" keeps the session for 30 days', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel(messages.login.rememberMe).check()
  await submitLogin(page, ADMIN)
  await expect(page).toHaveURL(ADMIN.home)
  expect(await sessionDays(page)).toBe(30)
})

test('a wrong ID number shows one message and keeps what was typed', async ({ page }) => {
  await page.goto('/login')
  await submitLogin(page, TEACHER, WRONG_ID)
  await expect(alert(page)).toHaveText(messages.auth.invalidCredentials)
  await expect(page).toHaveURL('/login')
  await expect(page.getByLabel(messages.fields.phoneNumber)).toHaveValue(TEACHER.phoneNumber)
  await expect(page.getByLabel(messages.fields.idNumber)).toHaveValue(WRONG_ID)
})

test('the 6th try with the same wrong numbers is refused, and the right numbers still work', async ({ page }, testInfo) => {
  // Each project locks its own student
  const who = newPerson(testInfo, 27, 1)
  await insertAccount(who)
  const answer = () => page.waitForResponse((response) => response.request().method() === 'POST')
  await page.goto('/login')
  for (let attempt = 1; attempt <= 6; attempt++) {
    const answered = answer()
    await submitLogin(page, who, WRONG_ID)
    await (await answered).finished()
    const { invalidCredentials, rateLimited } = messages.auth
    await expect(alert(page)).toHaveText(attempt <= 5 ? invalidCredentials : rateLimited)
    await expect(page).toHaveURL('/login')
  }
  await submitLogin(page, who)
  await expect(page).toHaveURL(who.home)
})

// A phone with a slow connection can send a form before the code of the page is there. A form without an action would then
// put its fields into the address, where the history of the browser and the logs of servers keep them
test('without JavaScript the login works, and no form puts a number into an address', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  const addresses: string[] = []
  page.on('request', (request) => addresses.push(request.url()))
  const phone = STUDENT.phoneNumber
  const typed = '123456780'

  await page.goto('/login')
  await submitLogin(page, STUDENT, typed)
  await expect(alert(page)).toHaveText(messages.auth.invalidCredentials)
  await expect(page).toHaveURL('/login')
  expect(await page.content()).not.toContain(typed)
  await submitLogin(page, ADMIN)
  await expect(page).toHaveURL(ADMIN.home)

  const { phoneNumber, idNumber } = messages.fields
  const texts = messages.accounts
  await page.goto('/admin/accounts/create')
  await page.getByLabel(texts.fullName).fill('بلا نص برمجي')
  await page.getByLabel(phoneNumber).fill(phone)
  await page.getByLabel(idNumber).fill(typed)
  // A finger cannot reach this button before the code is there (globals.css), but the keyboard still sends the form
  await page.getByRole('button', { name: texts.create.title }).press('Enter')
  await page.goto('/admin/accounts')
  await page.getByLabel(texts.list.search).fill(phone)
  await page.getByRole('button', { name: texts.list.submit, exact: true }).click()
  await expect(page.getByLabel(texts.list.search)).toHaveValue(phone)

  for (const address of [...addresses, page.url()]) {
    for (const number of [phone, typed, ADMIN.phoneNumber, ADMIN.idNumber]) expect(address).not.toContain(number)
  }
  await context.close()
})

test('a second login ends the first session, which then shows that it has expired', async ({ browser, page }) => {
  await logIn(page, OTHER_TEACHER)

  const other = await browser.newContext()
  await logIn(await other.newPage(), OTHER_TEACHER)
  await other.close()

  await page.reload()
  await expect(page).toHaveURL('/login?expired=1')
  await expect(alert(page)).toHaveText(messages.auth.sessionExpired)
})

test('a visitor is sent to the login page', async ({ page }) => {
  for (const path of ['/', '/403', ADMIN.home, TEACHER.home, STUDENT.home]) {
    await page.goto(path)
    await expect(page).toHaveURL('/login')
  }
  await expect(alert(page)).toHaveCount(0)
})

test('the logo and the name of the academy lead to the main page', async ({ page }) => {
  await logIn(page, ADMIN)
  const link = page.getByRole('banner').getByRole('link', { name: messages.app.name })
  for (const part of [link.getByRole('presentation'), link.getByText(messages.app.name)]) {
    await page.goto('/admin/accounts')
    await part.click()
    await expect(page).toHaveURL(ADMIN.home)
  }
})
