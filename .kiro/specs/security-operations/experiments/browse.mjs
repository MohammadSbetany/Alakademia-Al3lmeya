import { chromium, webkit } from '@playwright/test'
import { readFileSync } from 'node:fs'
const w = JSON.parse(readFileSync('../world.json')), BASE = 'http://localhost:3177'
const browser = await chromium.launch()
const errors = []
async function open(token) {
  const ctx = await browser.newContext({ baseURL: BASE, extraHTTPHeaders: { 'x-real-ip': '198.51.100.9' }, viewport: { width: 1280, height: 900 } })
  if (token) await ctx.addCookies([{ name: 'session', value: token, url: BASE }])
  const page = await ctx.newPage()
  const seen = []
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin === BASE && !/^\/(_next\/static|fonts|images|pdfjs)\//.test(u.pathname)) seen.push(`${r.method()} ${u.pathname}${r.headers()['next-router-prefetch'] ? ' (prefetch)' : ''}`) })
  page.on('console', (m) => { if (/Content Security|Refused|violat/i.test(m.text())) errors.push(m.text().slice(0, 300)) })
  page.on('pageerror', (e) => errors.push(`${page.url()} ${e.message.slice(0, 200)}`))
  return { page, seen, ctx }
}
const settle = async (page) => { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1200) }
const report = (name, seen) => { console.log(name.padEnd(34), String(seen.length).padStart(3), 'requests,', seen.filter((x) => x.includes('prefetch')).length, 'prefetches'); seen.length = 0 }
{ const { page, seen } = await open()
  const p = w.people[499]
  await page.goto('/login'); await settle(page); console.log(seen.join('\n')); report('login page', seen)
  await page.locator('input[name=phoneNumber]').fill(p.phone); await page.locator('input[name=idNumber]').fill(p.idNumber)
  await page.locator('button[type=submit]').first().click(); await page.waitForURL('**/student/dashboard'); await settle(page); report('login + dashboard', seen)
  await page.goto(`/exams/${w.midterm}`); await settle(page); report('exam page', seen)
  await page.goto(`/books/${w.edition}`); await settle(page); report('book, first page', seen)
  const canvas = await page.locator('canvas').count(); console.log('canvas', canvas)
  const font = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family)); console.log('fonts', font.join())
  for (let i = 0; i < 10; i++) { await page.getByRole('button', { name: /التالية/ }).first().click(); await page.waitForTimeout(250) }
  await settle(page); report('10 pages of the book, 4 a second', seen)
}
{ const { page, seen } = await open('admin-token')
  for (const path of ['/admin/dashboard', '/admin/accounts', '/admin/classes', `/admin/classes/${w.classId}`, `/admin/classes/${w.classId}/students`, '/admin/exams', '/admin/subjects', '/admin/books', '/admin/lectures']) {
    const r = await page.goto(path); await settle(page); report(`${path.slice(0, 26)} ${r.status()}`, seen) }
}
console.log('policy or page errors', errors.length, [...new Set(errors)].slice(0, 5))
await browser.close()
