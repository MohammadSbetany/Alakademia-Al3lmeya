// node look.mjs [filter]: every page at 360 and 1280: height, sideways overflow, errors, a picture
import { chromium } from 'playwright'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
const here = new URL('.', import.meta.url).pathname
const who = JSON.parse(readFileSync(here + 'who.json')), lists = JSON.parse(readFileSync(here + 'urls.json'))
const only = process.argv[2], out = []
mkdirSync(here + 'shots', { recursive: true })
const browser = await chromium.launch()
for (const [role, paths] of Object.entries(lists)) for (const width of [360, 1280]) {
  const context = await browser.newContext({ viewport: { width, height: width === 360 ? 640 : 800 }, extraHTTPHeaders: { 'x-real-ip': '10.8.8.8' } })
  await context.addCookies([{ name: 'session', value: who[role].token, url: 'http://127.0.0.1:3225' }])
  const page = await context.newPage()
  let errors = []
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 100)))
  for (const path of paths) {
    if (only && !`${role} ${path}`.includes(only)) continue
    errors = []
    await page.goto('http://127.0.0.1:3225' + path, { waitUntil: 'load', timeout: 60000 }).catch((e) => errors.push(e.message.slice(0, 80)))
    await page.waitForTimeout(700)
    const m = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, w: document.documentElement.scrollWidth, dom: document.querySelectorAll('*').length }))
    const name = `${role}${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (x) => x.slice(0, 4)).replace(/[^\w]+/g, '_')}`
    await page.screenshot({ path: `${here}shots/${name}-${width}.png`, clip: { x: 0, y: 0, width, height: Math.min(m.h, 2600) }, fullPage: true }).catch(() => {})
    out.push({ page: name, width, screens: Math.round(m.h / (width === 360 ? 640 : 800)), side: m.w > width ? m.w : '', dom: m.dom, errors: errors.join(' | ') })
  }
  await context.close()
}
await browser.close()
console.table(out)
if (!only) writeFileSync(here + `look-${process.env.NAME ?? 'before'}.json`, JSON.stringify(out, null, 1))
