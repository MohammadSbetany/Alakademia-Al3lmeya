import { expect, test, type Page } from '@playwright/test'
import { ADMIN, logIn, messages, STUDENT, submitLogin } from './accounts'

const FONT = 'IBM Plex Sans Arabic'

async function expectArabicLayout(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('body')).toHaveCSS('direction', 'rtl')
  await expect(page.locator('body')).toHaveCSS('font-family', new RegExp(`^"?${FONT}`))
  // The font itself arrived, and not only its name in the CSS
  const loaded = await page.evaluate(async (font) => {
    await document.fonts.ready
    return [...document.fonts].some((face) => face.family.includes(font) && face.status === 'loaded')
  }, FONT)
  expect(loaded).toBe(true)

  const extraWidth = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(extraWidth).toBeLessThanOrEqual(0)
}

async function expectLeftToRight(page: Page, label: string) {
  const field = page.getByLabel(label)
  await expect(field).toHaveAttribute('dir', 'ltr')
  await expect(field).toHaveCSS('direction', 'ltr')
  await expect(field).toHaveAttribute('inputmode', /^(tel|numeric)$/)
}

test('the login page, also with its messages', async ({ page }) => {
  await page.goto('/login?expired=1')
  await expectArabicLayout(page)
  await expectLeftToRight(page, messages.fields.phoneNumber)
  await expectLeftToRight(page, messages.fields.idNumber)

  await page.getByRole('button', { name: messages.login.submit }).click()
  await expect(page.getByText(messages.ui.fieldRequired)).toHaveCount(1)
  await expectArabicLayout(page)

  await submitLogin(page, { ...STUDENT, idNumber: '999999999' })
  await expect(page.getByText(messages.auth.invalidCredentials)).toBeVisible()
  await expectArabicLayout(page)
})

test('the activation page', async ({ page }) => {
  await page.goto('/activate')
  await expectArabicLayout(page)
  await expectLeftToRight(page, messages.fields.phoneNumber)
  await expectLeftToRight(page, messages.fields.idNumber)
  await expectLeftToRight(page, messages.fields.code)

  await page.getByRole('button', { name: messages.activate.submit }).click()
  await expectArabicLayout(page)
})

test('a dashboard and the page for a role that is not allowed', async ({ page }) => {
  await logIn(page, STUDENT)
  await expectArabicLayout(page)

  await page.goto(ADMIN.home)
  await expect(page).toHaveURL('/403')
  await expect(page.getByText(messages.auth.forbidden)).toBeVisible()
  await expectArabicLayout(page)
})
