import { expect, type Page } from '@playwright/test'
import { logIn, messages, TEACHER } from './accounts'
import { test } from './books-setup'

// Reading and download on the built site (spec 3, tasks 35 and 37). The webkit and mobile projects are 360 × 640

const t = messages.books

const position = (page: Page, number: number, count: number) =>
  expect(page.getByText(`صفحة ${number} من ${count}`, { exact: true })).toBeVisible()
/** The page is drawn, not only announced */
const drawn = (page: Page) => expect(page.getByRole('img').locator('canvas')).toBeVisible({ timeout: 20_000 })

test('login, and the sample book opens', async ({ page }) => {
  await logIn(page, TEACHER)
  await page.goto('/books', { waitUntil: 'domcontentloaded' })
  await page.getByRole('link', { name: `${t.read}: الفقه (تجريبي)` }).click()
  await position(page, 1, 12)
  await drawn(page)
})
