import { expect, test, type Page } from '@playwright/test'
import {
  ADMIN,
  LOCKED_STUDENTS,
  logIn,
  messages,
  OTHER_TEACHER,
  STUDENT,
  submitLogin,
  TEACHER,
} from './accounts'

// Next.js adds its own empty alert to every page
const alert = (page: Page) => page.getByRole('alert').filter({ hasText: /./ })

const sessionDays = async (page: Page) => {
  const cookie = (await page.context().cookies()).find(({ name }) => name === 'session')!
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' })
  return Math.round((cookie.expires - Date.now() / 1000) / (24 * 60 * 60))
}

for (const [role, who] of Object.entries({ admin: ADMIN, teacher: TEACHER, student: STUDENT })) {
  test(`${role} logs in, stays logged in and reaches the dashboard`, async ({ page }) => {
    await logIn(page, who)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`${messages.dashboard.welcome} ${who.fullName}`)
    expect(await sessionDays(page)).toBe(1)

    await page.goto('/login')
    await expect(page).toHaveURL(who.home)
  })
}

test('"remember me" keeps the session for 30 days', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel(messages.login.rememberMe).check()
  await submitLogin(page, ADMIN)
  await expect(page).toHaveURL(ADMIN.home)
  expect(await sessionDays(page)).toBe(30)
})

test('a wrong password shows one message and keeps the phone and ID number only', async ({ page }) => {
  await page.goto('/login')
  await submitLogin(page, TEACHER, 'wrong-password')
  await expect(alert(page)).toHaveText(messages.auth.invalidCredentials)
  await expect(page).toHaveURL('/login')
  await expect(page.getByLabel(messages.fields.phoneNumber)).toHaveValue(TEACHER.phoneNumber)
  await expect(page.getByLabel(messages.fields.idNumber)).toHaveValue(TEACHER.idNumber)
  await expect(page.getByLabel(messages.fields.password)).toHaveValue('')
})

test('the 6th try is refused, also with the right password', async ({ page }, testInfo) => {
  const who = LOCKED_STUDENTS[testInfo.project.name as keyof typeof LOCKED_STUDENTS]
  await page.goto('/login')
  for (let attempt = 1; attempt <= 5; attempt++) {
    await submitLogin(page, who, 'wrong-password')
    // The password is emptied when the answer arrives
    await expect(page.getByLabel(messages.fields.password)).toHaveValue('')
    await expect(alert(page)).toHaveText(messages.auth.invalidCredentials)
  }
  await submitLogin(page, who)
  await expect(alert(page)).toHaveText(messages.auth.rateLimited)
  await expect(page).toHaveURL('/login')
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
