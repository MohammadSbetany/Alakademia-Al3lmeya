import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
const w = JSON.parse(readFileSync('../world.json')), BASE='http://localhost:3138'
const b = await chromium.launch(); const c = await b.newContext({ extraHTTPHeaders: { 'x-real-ip': '198.51.100.9' } })
await c.addCookies([{ name: 'session', value: 'admin-token', url: BASE }])
const p = await c.newPage(); let seen = {}; let policy = 0
p.on('console', m => { if (/Content Security|violat/i.test(m.text())) policy++; if (m.type()==='error') console.log('CONSOLE', m.text().slice(0,200)) })
p.on('request', r => { const u = new URL(r.url()).pathname; if (!/^\/(_next\/static|fonts|images|pdfjs)\//.test(u)) { const k = r.method()+' '+u.replace(/[0-9a-f-]{36}/g,'*').replace(/pages\/\d+/,'pages/N')+(r.headers()['next-router-prefetch']?' prefetch':''); seen[k]=(seen[k]??0)+1 } })
const show = n => { console.log(n, Object.values(seen).reduce((a,b)=>a+b,0), JSON.stringify(seen)); seen = {} }
await p.goto(BASE+`/books/${w.edition}`); await p.waitForTimeout(4000); show('open book')
console.log('canvas', await p.locator('canvas').count(), 'policy', policy)
console.log((await p.locator('body').innerText()).slice(0,300).replace(/\n/g,' | ')); console.log(await p.locator('button').allInnerTexts())
const next = p.getByRole('button', { name: /التالي/ }).first()
const t = Date.now(); for (let i=0;i<40;i++) await next.click({ timeout: 2000 }).catch(e=>console.log(e.message.slice(0,80)))
console.log('40 clicks in ms', Date.now()-t); await p.waitForTimeout(3000); show('40 fast pages')
await b.close()
