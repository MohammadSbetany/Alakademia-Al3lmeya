import { expect, type Locator, type Page } from '@playwright/test'

/** Before this, a tap or a key may be lost: React has not taken over the page yet */
export async function ready(control: Locator) {
  await expect.poll(() => control.evaluate((node) => Object.keys(node).some((key) => key.startsWith('__reactProps')))).toBe(true)
}

export async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra, 'horizontal scrolling').toBeLessThanOrEqual(0)
}

/** Nothing lies over the middle of the focused control, such as a bar that stays on the screen */
export async function expectFocusVisible(page: Page) {
  const covered = await page.evaluate(() => {
    const element = document.activeElement as HTMLElement
    const { x, y, width, height } = element.getBoundingClientRect()
    const top = document.elementFromPoint(x + width / 2, y + height / 2)
    const bar = document.querySelector('[data-save-bar]')?.getBoundingClientRect()
    return element === top || element.contains(top)
      ? null
      : `${element.getAttribute('aria-label') ?? element.outerHTML.slice(0, 80)} at ${Math.round(y)}-${Math.round(y + height)}, bar ${Math.round(bar?.top ?? -1)}, scrolled ${window.scrollY}`
  })
  expect(covered, 'the focus is behind something').toBeNull()
}
