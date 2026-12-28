import { expect } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { newSubject, publish, test, testBook } from './books-setup'
import { expectNoSidewaysScroll } from './lecture-checks'

const t = messages.books

test('a whole page fits the window of a computer, and a phone has no button for it', async ({ page, viewport }) => {
  const subject = await newSubject('صفحة كاملة')
  const edition = await publish(subject.id, testBook('fit.pdf', { pages: 3 }))
  await logIn(page, ADMIN)
  const frame = page.getByRole('img', { name: /^صفحة/ })
  const drawn = () => expect(frame.locator('canvas')).toBeVisible({ timeout: 20_000 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const box = async () => (await frame.boundingBox())!
  await page.goto(`/books/${edition.id}`)
  await drawn()
  const wide = await box()

  if (viewport!.width < 1024) {
    await expect(button(t.wholePage)).toHaveCount(0)
    // The choice of a wider window changes nothing here
    await page.evaluate(() => localStorage.setItem('reader-whole-page', '1'))
    await page.reload()
    await drawn()
    expect(await box()).toEqual(wide)
    return
  }

  /** The whole page stands above the page buttons, in the middle, with its own shape */
  const isWhole = () => expect(async () => {
    const now = await box()
    const buttons = (await page.getByRole('navigation', { name: t.readerExtra.pages }).boundingBox())!
    expect(now.y).toBeGreaterThanOrEqual(-1)
    expect(now.y + now.height).toBeLessThanOrEqual(buttons.y + 1)
    expect(now.height).toBeGreaterThan(buttons.y - 20)
    expect(Math.abs(now.width / now.height - wide.width / wide.height)).toBeLessThan(0.01)
    expect(Math.abs(now.x + now.width / 2 - (wide.x + wide.width / 2))).toBeLessThan(2)
  }).toPass()

  expect(wide.height).toBeGreaterThan(viewport!.height)
  await button(t.wholePage).click()
  await expect(button(t.wholePage)).toHaveAttribute('aria-pressed', 'true')
  await isWhole()
  await expectNoSidewaysScroll(page)

  await button(t.nextPage).click()
  await expect(frame).toHaveAttribute('aria-label', /2/)
  await drawn()
  await isWhole()

  await button(t.zoomIn).click()
  await expect(frame.locator('canvas')).toHaveAttribute('style', /width: 150%/)
  await button(t.zoomOut).click()
  await expect(frame.locator('canvas')).toHaveAttribute('style', /width: 100%/)

  // Another height of the window, and the next visit
  await page.setViewportSize({ width: 1280, height: 900 })
  await isWhole()
  await page.goto(`/books/${edition.id}`)
  await drawn()
  await expect(button(t.wholePage)).toHaveAttribute('aria-pressed', 'true')
  await isWhole()

  await button(t.wholePage).click()
  await expect(async () => expect((await box()).width).toBeCloseTo(wide.width, 0)).toPass()
})
