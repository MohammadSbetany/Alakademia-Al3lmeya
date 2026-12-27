import { chromium } from './lab/node_modules/@playwright/test/index.mjs'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const w = JSON.parse(readFileSync('world.json')), BASE = 'http://localhost:3138', b = await chromium.launch()
const c = await b.newContext({ extraHTTPHeaders: { 'x-real-ip': '198.51.100.9' } }), p = await c.newPage(), q = await (await b.newContext({ extraHTTPHeaders: { 'x-real-ip': '198.51.100.9' } })).newPage()
const fill = async (page, n) => { await page.locator('input[name=phoneNumber]').fill(w.people[n].phone); await page.locator('input[name=idNumber]').fill(w.people[n].idNumber) }
await p.goto(BASE + '/login'); await fill(p, 20)
await q.goto(BASE + '/login'); await fill(q, 21); await q.locator('button[type=submit]').first().click(); await q.waitForURL('**/student/dashboard'); await q.waitForTimeout(1500)
writeFileSync('go', ''); while (existsSync('go')) await new Promise((r) => setTimeout(r, 200))
let full = 0; q.on('request', (r) => { if (r.isNavigationRequest()) full++ })
await p.locator('button[type=submit]').first().click(); await p.waitForTimeout(3000); console.log('old login form ->', p.url().replace(BASE, ''), (await p.locator('h1').first().innerText()).slice(0, 40))
await q.locator('a[href="/student/exams"]').first().click(); await q.waitForTimeout(3000); console.log('old page, click ->', q.url().replace(BASE, ''), (await q.locator('h1').first().innerText()).slice(0, 40), 'full loads', full)
await b.close()
