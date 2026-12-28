import { expect, type Locator, type Page } from '@playwright/test'

/** Before this, a tap or a key may be lost: React has not taken over the page yet */
export async function ready(control: Locator) {
  await expect.poll(() => control.evaluate((node) => Object.keys(node).some((key) => key.startsWith('__reactProps')))).toBe(true)
}

/**
 * The page has all its parts. <Suspense> sends some of them later, and React shows them up to 300 ms after the last byte, so
 * also after `load`. Until then the comment in front of such a part is "$?" (not here yet) or "$~" (here, not shown yet)
 */
export async function streamed(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    if (document.readyState === 'loading') return false
    const comments = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT)
    while (comments.nextNode()) if (['$?', '$~'].includes((comments.currentNode as Comment).data)) return false
    return true
  }), { message: 'a part of the page never came' }).toBe(true)
}

export async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra, 'horizontal scrolling').toBeLessThanOrEqual(0)
}

/** The key that goes to the next control. In Safari Tab alone goes only to fields, and Option+Tab to everything */
export function pressTab(page: Page, back = false) {
  const option = page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+' : ''
  return page.keyboard.press(`${option}${back ? 'Shift+' : ''}Tab`)
}

/**
 * router.refresh() of this page, until its answer is complete. Call it before the refresh. When a test opens an address
 * while a refresh runs, Safari cancels the refresh, and Next.js then loads the old page again instead of the new one
 */
export async function refreshed(page: Page) {
  const response = await page.waitForResponse((answer) => {
    const headers = answer.request().headers()
    return !!headers.rsc && !headers['next-router-prefetch'] && new URL(answer.url()).pathname === new URL(page.url()).pathname
  })
  await response.finished()
}

/** Nothing lies over the middle of the focused control, such as a bar that stays on the screen */
export async function expectFocusVisible(page: Page) {
  // Safari scrolls to the focused control a moment later
  await expect.poll(() => page.evaluate(() => {
    const element = document.activeElement as HTMLElement
    const { x, y, width, height } = element.getBoundingClientRect()
    const top = document.elementFromPoint(x + width / 2, y + height / 2)
    const bar = document.querySelector('[data-save-bar]')?.getBoundingClientRect()
    return element === top || element.contains(top)
      ? null
      : `${element.getAttribute('aria-label') ?? element.outerHTML.slice(0, 80)} at ${Math.round(y)}-${Math.round(y + height)}, bar ${Math.round(bar?.top ?? -1)}, scrolled ${window.scrollY}`
  }), { message: 'the focus is behind something' }).toBeNull()
}
