import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
const w = JSON.parse(readFileSync('../world.json')), BASE='http://localhost:3138'
const HTML = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>x</title><p>الموقع مشغول الآن 429</p></html>'
const kinds = { html: ['text/html; charset=utf-8', HTML], json: ['application/json', '{"success":false,"error":"auth.busy"}'], text: ['text/plain', 'busy'] }
const b = await chromium.launch()
async function open(token) { const c = await b.newContext({ extraHTTPHeaders: { 'x-real-ip': '198.51.100.9' }, viewport: { width: 360, height: 640 } }); if (token) await c.addCookies([{ name: 'session', value: token, url: BASE }]); const p = await c.newPage(); p.on('pageerror', e => console.log('   pageerror', e.message.slice(0,120))); return p }
const block = (p, kind) => p.route((u) => !/\/(_next\/static|fonts|images|pdfjs)\//.test(u.pathname), (r) => r.fulfill({ status: 429, headers: { 'content-type': kinds[kind][0], 'retry-after': '20', 'cache-control': 'no-store' }, body: kinds[kind][1] }))
const text = async (p) => `${p.url().replace(BASE,'')} :: ${(await p.locator('body').innerText()).replace(/\s+/g,' ').slice(0,230)}`
for (const kind of Object.keys(kinds)) {
  console.log('=====', kind)
  let p = await open(); await p.goto(BASE+'/login'); await p.locator('input[name=phoneNumber]').fill('0590000001'); await p.locator('input[name=idNumber]').fill('123456789')
  await block(p, kind); await p.locator('button[type=submit]').first().click(); await p.waitForTimeout(1500); console.log('login form:', await text(p)); await p.context().close()
  p = await open('admin-token'); await p.goto(BASE+'/admin/dashboard'); await p.waitForTimeout(800); await block(p, kind)
  await p.locator('main a[href="/admin/subjects"], a[href="/admin/subjects"]').first().click(); await p.waitForTimeout(2000); console.log('link:', await text(p)); await p.context().close()
  p = await open('admin-token'); await p.goto(BASE+`/books/${w.edition}`); await p.waitForTimeout(2500); await p.unrouteAll(); await block(p, kind)
  for (let i=0;i<4;i++) await p.getByRole('button', { name: 'الصفحة التالية' }).click(); await p.waitForTimeout(1500); console.log('reader:', await text(p)); await p.context().close()
}
await b.close()
