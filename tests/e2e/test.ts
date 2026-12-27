import { test as base, type Page } from '@playwright/test'

export const test = base.extend<{ endlessLoads: void }>({
  /**
   * WebKit sometimes never sends `load` for a page that is complete and works (about 1 in 20 tests, also without
   * JavaScript, and never when only that page is loaded again and again). page.goto() would then wait until the test is
   * over. So in WebKit every page waits for `load` as usual, but not longer than 3 seconds. The report names each case
   */
  endlessLoads: [async ({ page, browserName }, use, testInfo) => {
    const pages: Page = Object.getPrototypeOf(page)
    const { goto, reload } = pages
    const loaded = async (one: Page) => {
      const address = one.url()
      await one.waitForLoadState('load', { timeout: 3_000 }).catch(() => {
        testInfo.annotations.push({ type: 'load never ended', description: new URL(address).pathname })
        console.log(`webkit: the loading never ended: ${new URL(address).pathname}`)
      })
    }
    if (browserName === 'webkit') {
      pages.goto = async function (this: Page, url, options) {
        if (options?.waitUntil) return goto.call(this, url, options)
        const response = await goto.call(this, url, { ...options, waitUntil: 'domcontentloaded' })
        await loaded(this)
        return response
      }
      pages.reload = async function (this: Page, options) {
        if (options?.waitUntil) return reload.call(this, options)
        const response = await reload.call(this, { ...options, waitUntil: 'domcontentloaded' })
        await loaded(this)
        return response
      }
    }
    await use()
    Object.assign(pages, { goto, reload })
  }, { auto: true }],
})
