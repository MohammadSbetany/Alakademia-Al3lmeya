import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
const w = JSON.parse(readFileSync('../world.json')), BASE='http://localhost:3138'
const b = await chromium.launch(); const c = await b.newContext({ extraHTTPHeaders: { 'x-real-ip': '198.51.100.9' } }); const p = await c.newPage()
const u = w.people[497]
await p.goto(BASE+'/login'); await p.locator('input[name=phoneNumber]').fill(u.phone); await p.locator('input[name=idNumber]').fill(u.idNumber); await p.locator('button[type=submit]').first().click(); await p.waitForURL('**/student/dashboard'); await p.waitForTimeout(2000)
console.log('login done')
// Only prefetches are refused: does a click still work?
const c2 = await b.newContext({ extraHTTPHeaders: { 'x-real-ip': '198.51.100.9' } }); await c2.addCookies([{ name: 'session', value: 'admin-token', url: BASE }]); const q = await c2.newPage()
let refused=0; q.on('pageerror', e=>console.log('pageerror',e.message)); let full=0; q.on('request', r=>{ if (r.isNavigationRequest()) full++ })
await q.route(()=>true, r => { if (r.request().headers()['next-router-prefetch']) { refused++; return r.fulfill({ status: 429, contentType: 'text/html', body: 'x' }) } return r.continue() })
await q.goto(BASE+'/admin/dashboard'); await q.waitForTimeout(1500)
for (const h of ['/admin/subjects','/admin/classes','/admin/dashboard']) { await q.locator(`a[href="${h}"]`).first().click(); await q.waitForTimeout(1500); console.log(q.url().replace(BASE,''), (await q.locator('h1').first().innerText())) }
console.log({ refused, full }); await b.close()
