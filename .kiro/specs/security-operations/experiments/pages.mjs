import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
const w = JSON.parse(readFileSync('../world.json')), BASE='http://localhost:3138'
const b = await chromium.launch(); const c = await b.newContext({ extraHTTPHeaders: { 'x-real-ip': '198.51.100.9' }, viewport: { width: 1280, height: 900 } })
await c.addCookies([{ name: 'session', value: 'admin-token', url: BASE }])
const p = await c.newPage(); let n=0, pre=0
p.on('request', r => { const u = new URL(r.url()).pathname; if (!/^\/(_next\/static|fonts|images|pdfjs)\//.test(u)) { n++; if (r.headers()['next-router-prefetch']) pre++ } })
for (const path of ['/admin/dashboard','/admin/accounts','/admin/classes',`/admin/classes/${w.classId}`,`/admin/classes/${w.classId}/students`,'/admin/exams','/admin/subjects','/admin/books','/admin/lectures',`/admin/exams/${w.midterm}`]) {
  n=pre=0; const r = await p.goto(BASE+path); await p.waitForTimeout(1500); const a=n
  for (let i=0;i<30;i++) { await p.mouse.wheel(0,900); await p.waitForTimeout(80) } await p.waitForTimeout(1500)
  console.log(path.replace(/[0-9a-f-]{36}/,'*').padEnd(28), r.status(), 'requests', a, 'after scrolling', n, 'prefetch', pre)
}
await b.close()
