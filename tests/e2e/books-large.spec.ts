import { statSync } from 'node:fs'
import { expect, type Page } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { largeBook, newSubject, publish, test } from './books-setup'

// Large books on a slow connection (spec 3, task 38). Slow, so only when asked for: E2E_LARGE=1.
// Chromium at 360 × 640. The times are only reliable on a quiet computer

const t = messages.books

test.skip(!process.env.E2E_LARGE, 'only with E2E_LARGE=1')
test.skip(({ browserName, viewport }) => browserName !== 'chromium' || viewport?.width !== 360, 'Chromium at 360px only')
test.describe.configure({ timeout: 20 * 60_000 })

const canvas = (page: Page) => page.getByRole('img').locator('canvas')

/** Does what opens another page, and waits until that one is drawn, not the one before */
async function turn(page: Page, change: () => Promise<void>, limit: number) {
  await canvas(page).evaluate((shown) => void (shown.dataset.before = 'yes'))
  const from = Date.now()
  await change()
  await expect(page.locator('[role=img] canvas:not([data-before])')).toBeVisible({ timeout: limit })
  return Date.now() - from
}

async function published(pages: number, imageBytes: number) {
  const subject = await newSubject(`كبير ${pages}`)
  const path = await largeBook(`large-${pages}.pdf`, { pages, imageBytes })
  const edition = await publish(subject.id, path)
  return { edition, size: statSync(path).size }
}

test('300 pages and 150 MB at 1.6 Mbps: the first page and three jumps', async ({ page, context }) => {
  const { edition, size } = await published(300, 500_000)
  expect(size).toBeGreaterThan(150_000_000)
  await logIn(page, ADMIN)

  const requests: string[] = []
  page.on('request', (request) => requests.push(new URL(request.url()).pathname))
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.clearBrowserCache')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000,
  })

  const from = Date.now()
  await page.goto(`/books/${edition.id}`, { waitUntil: 'domcontentloaded' })
  await expect(canvas(page)).toBeVisible({ timeout: 60_000 })
  const first = Date.now() - from
  console.log(`first page after ${first} ms`)

  const jumps: number[] = []
  for (const number of [150, 299, 37]) {
    await page.getByLabel(t.goTo).fill(String(number))
    jumps.push(await turn(page, () => page.getByRole('button', { name: t.readerExtra.go, exact: true }).click(), 60_000))
    await expect(page.getByText(`صفحة ${number} من 300`, { exact: true })).toBeVisible()
  }
  console.log(`jumps after ${jumps.join(', ')} ms`)

  expect(first).toBeLessThan(15_000)
  for (const jump of jumps) expect(jump).toBeLessThan(5000)
  // Only page files: never the original
  expect(requests.filter((path) => /download|original/.test(path))).toEqual([])
})

test('500 pages one after another without a reload', async ({ page, context }) => {
  const { edition } = await published(500, 300_000)
  await logIn(page, ADMIN)
  await page.goto(`/books/${edition.id}`, { waitUntil: 'domcontentloaded' })
  await expect(canvas(page)).toBeVisible({ timeout: 60_000 })

  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  const memory = async (number: number) => {
    const { metrics } = await cdp.send('Performance.getMetrics')
    const heap = metrics.find(({ name }) => name === 'JSHeapUsedSize')!.value
    console.log(`page ${number}: JavaScript memory ${Math.round(heap / 1024 / 1024)} MB`)
  }
  let loads = 0
  page.on('load', () => loads++)
  await page.evaluate(() => void ((window as { notReloaded?: boolean }).notReloaded = true))

  const next = page.getByRole('button', { name: t.nextPage, exact: true })
  await memory(1)
  for (let number = 2; number <= 500; number++) {
    await turn(page, () => next.click(), 30_000)
    if (number % 100 === 0) await memory(number)
  }
  await expect(page.getByText('صفحة 500 من 500', { exact: true })).toBeVisible()
  expect(loads).toBe(0)
  expect(await page.evaluate(() => (window as { notReloaded?: boolean }).notReloaded)).toBe(true)
})
