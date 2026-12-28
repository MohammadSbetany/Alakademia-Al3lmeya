import { expect, type Page } from '@playwright/test'
import { ADMIN, logIn, messages, STUDENT, submitLogin, TEACHER, WRONG_ID } from './accounts'
import { test } from './test'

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
  await expect(page.getByText(messages.account.idNumberInvalid)).toHaveCount(1)
  await expectArabicLayout(page)

  await submitLogin(page, STUDENT, WRONG_ID)
  await expect(page.getByText(messages.auth.invalidCredentials)).toBeVisible()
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

test('the bar of a student has five links on one line each, and none is cut at 200% (grades 12.1)', async ({ page, viewport }) => {
  test.skip(viewport!.width >= 640, 'only phones have the bar')
  await logIn(page, STUDENT)
  const links = page.locator('[data-bottom-nav] a')
  const lines = () =>
    links.evaluateAll((all) => all.map((link) => {
      const text = document.createRange()
      text.selectNodeContents(link)
      const [box, words] = [link.getBoundingClientRect(), text.getBoundingClientRect()]
      const rows = new Set([...text.getClientRects()].map(({ top }) => Math.round(top)))
      return { rows: rows.size, inside: words.left >= box.left - 1 && words.right <= box.right + 1 }
    }))
  await expect(links).toHaveCount(5)
  expect(await lines()).toEqual(Array(5).fill({ rows: 1, inside: true }))

  // A zoom of 200% is a page with half the width
  await page.setViewportSize({ width: 180, height: 320 })
  await expect(page.locator('[data-bottom-nav]')).toHaveCSS('position', 'static')
  expect((await lines()).every(({ inside }) => inside)).toBe(true)
  await expectArabicLayout(page)

  const grades = links.filter({ hasText: messages.grades.title })
  await grades.click()
  await expect(page).toHaveURL('/student/grades')
  await expect(grades).toHaveAttribute('aria-current', 'page')
})

test('the bar of links is as high as globals.css says, so a save bar stands above it', async ({ page, viewport }) => {
  test.skip(viewport!.width >= 640, 'only phones have the bar')
  for (const person of [ADMIN, TEACHER, STUDENT]) {
    await page.context().clearCookies()
    await logIn(page, person)
    await expectArabicLayout(page)
    const [bar, known] = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.height = 'var(--bottom-nav-height)'
      document.body.append(probe)
      return [document.querySelector('[data-bottom-nav]')!, probe].map((element) => element.getBoundingClientRect().height)
    })
    expect(bar).toBeCloseTo(known, 0)
  }
})
