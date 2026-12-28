import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, type TestInfo } from '@playwright/test'
import { picturePdf } from '../../scripts/test-pdf'
import { ADMIN, logIn, messages, TEACHER } from './accounts'
import { bookFile, newReader, newSubject, publish, test, testBook } from './books-setup'

// Reading and download on the built site (spec 3, tasks 35 and 37). The webkit and mobile projects are 360 × 640

const t = messages.books
const GROUP = 8

test.describe.configure({ timeout: 90_000 })

const position = (page: Page, number: number, count: number) =>
  expect(page.getByText(`صفحة ${number} من ${count}`, { exact: true })).toBeVisible()
/** The page is drawn, not only announced */
const drawn = (page: Page) => expect(page.getByRole('img').locator('canvas')).toBeVisible({ timeout: 20_000 })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const open = (page: Page, address: string) => page.goto(address, { waitUntil: 'domcontentloaded' })

async function jump(page: Page, number: string) {
  await page.getByLabel(t.goTo).fill(number)
  await button(page, t.readerExtra.go).click()
}

/** A published book, and a new student who may read it */
async function prepare(testInfo: TestInfo, number: number, pages: number) {
  const subject = await newSubject('قراءة')
  const path = testBook(`book-${number}.pdf`, { pages })
  const edition = await publish(subject.id, path)
  const student = await newReader(testInfo, GROUP, number, subject.id)
  return { subject, path, edition, student }
}

test('login, and the sample book opens', async ({ page }) => {
  await logIn(page, TEACHER)
  await open(page, '/books')
  await page.getByRole('link', { name: `${t.read}: الفقه (تجريبي)` }).click()
  await position(page, 1, 12)
  await drawn(page)
  await button(page, t.nextPage).click()
  await drawn(page)
  // Nothing of the book is kept on the device (7.10)
  const kept = await page.evaluate(async () => ({
    workers: (await navigator.serviceWorker?.getRegistrations() ?? []).length,
    caches: await caches.keys(),
    databases: await indexedDB.databases(),
    texts: [...Object.keys(localStorage), ...Object.keys(sessionStorage)],
  }))
  expect(kept).toEqual({ workers: 0, caches: [], databases: [], texts: [] })
})

test('read, jump, zoom, a replaced file, download, logout and back', async ({ page }, testInfo) => {
  const { subject, edition, student } = await prepare(testInfo, 1, 10)
  await logIn(page, student)
  await open(page, '/books')
  await page.getByRole('link', { name: `${t.read}: ${subject.name}` }).click()
  await position(page, 1, 10)
  await drawn(page)
  // On the screen without scrolling, although the page is higher than the window
  await expect(button(page, t.nextPage)).toBeInViewport({ ratio: 1 })
  await button(page, t.nextPage).click()
  await position(page, 2, 10)

  await jump(page, '٥')
  await position(page, 5, 10)
  await drawn(page)
  await jump(page, '99')
  await expect(page.getByText('أدخل رقمًا بين 1 و10')).toBeVisible()
  await position(page, 5, 10)

  const canvas = page.getByRole('img').locator('canvas')
  await button(page, t.zoomIn).click()
  await expect(canvas).toHaveAttribute('style', /width: 150%/)
  await button(page, t.zoomOut).click()
  await expect(canvas).toHaveAttribute('style', /width: 100%/)

  // The file is replaced while the book is open. Page 10 was not loaded ahead
  const newFile = testBook('replaced.pdf', { pages: 14 })
  await publish(subject.id, newFile, edition.id)
  await jump(page, '10')
  await expect(page.getByText(t.updated)).toBeVisible()
  await expect(page.getByRole('img')).toHaveCount(0)
  await button(page, t.openBook).click()
  await expect(page.getByText(/^صفحة \d+ من 14$/)).toBeVisible()
  await drawn(page)

  await open(page, '/books')
  const downloading = page.waitForEvent('download')
  await page.getByRole('link', { name: new RegExp(`تحميل.*: ${subject.name}`) }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe(`كتاب ${subject.name}.pdf`)
  expect(readFileSync(await download.path()).equals(readFileSync(newFile))).toBe(true)

  await open(page, `/books/${edition.id}`)
  await drawn(page)
  await button(page, messages.navigation.logout).click()
  await expect(page).toHaveURL(/\/login/)
  // WebKit does not always send `load` after "back"
  await page.goBack({ waitUntil: 'commit' })
  await expect(page).toHaveURL(/\/login/)
  await expect(page.locator('canvas')).toHaveCount(0)
})

test('logout in another tab', async ({ page, context }, testInfo) => {
  const { edition, student } = await prepare(testInfo, 2, 3)
  await logIn(page, student)
  await open(page, `/books/${edition.id}`)
  await drawn(page)

  const other = await context.newPage()
  await open(other, '/books')
  await button(other, messages.navigation.logout).click()
  await expect(other).toHaveURL(/\/login/)
  await expect(page).toHaveURL('/login?expired=1', { timeout: 15_000 })
  await expect(page.locator('canvas')).toHaveCount(0)
})

test('JPEG, JPEG 2000, JBIG2 and text pages are drawn', async ({ page }) => {
  const fixture = (name: string) => readFileSync(join(import.meta.dirname, '../fixtures/books', name))
  await logIn(page, ADMIN)
  // A JPEG made by this browser: a black square
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 80
    const draw = canvas.getContext('2d')!
    draw.fillStyle = 'white'
    draw.fillRect(0, 0, 64, 80)
    draw.fillStyle = 'black'
    draw.fillRect(16, 20, 32, 40)
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  const files = {
    jpeg: picturePdf(Buffer.from(jpeg, 'base64'), 'DCTDecode', 64, 80, 8, 'DeviceRGB'),
    jpx: fixture('jpx.pdf'),
    jbig2: fixture('jbig2.pdf'),
    text: readFileSync(testBook('text.pdf', { pages: 1 })),
  }
  for (const [kind, content] of Object.entries(files)) {
    const subject = await newSubject(kind)
    const edition = await publish(subject.id, bookFile(`${kind}.pdf`, content))
    await open(page, `/books/${edition.id}`)
    await drawn(page)
    // A decoder that fails leaves the page white
    const dark = await page.getByRole('img').locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      return data.filter((value, i) => i % 4 === 0 && value < 128 && data[i + 3] === 255).length
    })
    expect(dark, kind).toBeGreaterThan(0)
  }
})

/** No scrolling to the side, and every control is large enough and has an Arabic name */
async function fits(page: Page, where: string) {
  const problems = await page.evaluate(() => {
    const controls = [...document.querySelectorAll<HTMLElement>('main :is(a[href], button, input)')]
    const bad = controls.filter((control) => control.checkVisibility()).flatMap((control) => {
      const input = control instanceof HTMLInputElement ? control : null
      const name = control.getAttribute('aria-label') || input?.labels?.[0]?.textContent || control.textContent || ''
      const { width, height } = control.getBoundingClientRect()
      const small = width < 43.5 || height < 43.5
      return small || !/[\u0600-\u06FF]/.test(name) ? [`${control.tagName} "${name}" ${width}×${height}`] : []
    })
    const { scrollWidth, clientWidth } = document.documentElement
    return scrollWidth > clientWidth ? [...bad, `scrolls to the side: ${scrollWidth} > ${clientWidth}`] : bad
  })
  expect(problems, where).toEqual([])
}

test('360px, upright and sideways', async ({ page }, testInfo) => {
  const { edition, student } = await prepare(testInfo, 3, 3)
  await logIn(page, student)
  for (const viewport of [{ width: 360, height: 640 }, { width: 640, height: 360 }]) {
    await page.setViewportSize(viewport)
    await open(page, '/books')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await fits(page, `list ${viewport.width}`)
    await open(page, `/books/${edition.id}`)
    await drawn(page)
    await fits(page, `reader ${viewport.width}`)
    await button(page, t.zoomIn).click()
    await fits(page, `zoomed ${viewport.width}`)
  }
})

test('a page that fails, and "إعادة المحاولة"', async ({ page }, testInfo) => {
  const { edition, student } = await prepare(testInfo, 4, 3)
  await logIn(page, student)
  const files = /\/api\/books\/files\/[^/]+\/pages\/\d+$/
  await page.route(files, (route) => route.abort('connectionfailed'))
  await open(page, `/books/${edition.id}`)
  await expect(page.getByText(t.pageFailed)).toBeVisible()
  await page.unroute(files)
  await button(page, t.retry).click()
  await drawn(page)
  await expect(page.getByText(t.pageFailed)).toHaveCount(0)
})
