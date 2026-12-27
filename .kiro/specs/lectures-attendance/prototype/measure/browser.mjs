import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const seed = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url), 'utf8'))
const BASE = 'http://localhost:4577'
const sql = (q) => execFileSync('psql', ['-d', 'alakademia_test_lectures_web', '-Atc', q], { encoding: 'utf8' }).trim()
const audits = (id) => Number(sql(`select count(*) from audit_logs where details->>'lectureId' = '${id}'`))
const ok = (name, cond, extra = '') => console.log(cond ? 'ok  ' : 'FAIL', name, extra)
const browser = await chromium.launch()
const open = async (n, who = `${seed.teacher}:TEACHER`) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, baseURL: BASE })
  await context.addCookies([{ name: 'who', value: encodeURIComponent(who), url: BASE }])
  const page = await context.newPage()
  page.on('console', (m) => m.type() === 'error' && !/Failed to load|ERR_/.test(m.text()) && console.log('console:', m.text()))
  await page.goto(`/teacher/lectures/${seed.lectures[n].id}`)
  await page.waitForLoadState('networkidle')
  return { context, page, id: seed.lectures[n].id }
}
const save = (p) => p.getByRole('button', { name: 'حفظ الحضور' })
const absent = (p, i) => p.getByRole('button', { name: /^غائب: / }).nth(i)
const rest = (p) => p.getByRole('button', { name: 'تحديد الباقين حاضرين' })
const says = (p, text, timeout = 5000) => p.getByText(text).first().waitFor({ timeout }).then(() => true, () => false)

{ // 7.3, 7.6
  const { page, id, context } = await open(0)
  let taps = 0
  const tap = async (l) => { taps++; await l.tap() }
  for (const i of [3, 17, 39]) await tap(absent(page, i))
  await tap(rest(page))
  await page.screenshot({ path: 'measure/form.png' })
  await tap(save(page))
  ok('7.3 taps', await says(page, 'تم حفظ الحضور') && taps === 5, taps)
  ok('totals', await says(page, 'حاضر: 37، غائب: 3، لم يُسجَّل: 0'))
  ok('saved in the database', sql(`select count(*) filter (where status='PRESENT') || ' ' || count(*) filter (where status='ABSENT') from attendance where lecture_id='${id}'`) === '37 3')
  let inView = true
  for (const y of [0, 500, 1500, 9999]) { await page.evaluate((v) => scrollTo(0, v), y); const b = await save(page).boundingBox(); inView &&= b.y >= 0 && b.y + b.height <= 640 }
  ok('7.6 bar always on the screen', inView)
  ok('no horizontal scrolling', await page.evaluate(() => document.documentElement.scrollWidth <= 360))
  ok('targets 44px', await page.evaluate(() => [...document.querySelectorAll('button, select, input')].every((b) => b.getBoundingClientRect().height >= 44 && b.getBoundingClientRect().width >= 44)))
  await page.screenshot({ path: 'measure/saved.png' })
  await context.close()
}
{ // 7.10, 7.11 offline
  const { page, id, context } = await open(1)
  await rest(page).tap(); await context.setOffline(true); await save(page).tap()
  ok('offline: text', await says(page, 'تعذّر الحفظ'))
  ok('offline: never saved text', !(await page.getByText('تم حفظ الحضور').count()))
  await context.setOffline(false); await save(page).tap()
  ok('offline: then saved', await says(page, 'تم حفظ الحضور') && audits(id) === 40, audits(id))
  await context.close()
}
{ // Lost answer
  const { page, id, context } = await open(2)
  let requests = 0
  await page.route('**/attendance', async (r) => { requests++; if (requests === 1) { await r.fetch(); await r.abort() } else await r.continue() })
  await absent(page, 0).tap(); await rest(page).tap(); await save(page).tap()
  ok('lost answer: text', await says(page, 'تعذّر الحفظ') && audits(id) === 40)
  await save(page).tap()
  ok('7.11 saved once', await says(page, 'تم حفظ الحضور') && audits(id) === 40, audits(id))
  await context.close()
}
{ // Timeout, second try, a link during the save
  const { page, id, context } = await open(3)
  let requests = 0
  await page.route('**/attendance', async (r) => { requests++; if (requests > 1) await r.continue() })
  await rest(page).tap(); const t = Date.now(); await save(page).tap()
  ok('7.9 pending', await says(page, 'جارٍ التنفيذ'))
  await page.getByRole('button', { name: 'جارٍ' }).tap({ timeout: 1000 }).catch(() => {})
  await absent(page, 5).tap() // Another choice while it runs
  ok('timeout: text', await says(page, 'تعذّر الحفظ', 25000), `${Date.now() - t} ms, ${requests} request`)
  const t2 = Date.now(); await save(page).tap()
  ok('second try is not blocked', await says(page, 'تم حفظ الحضور') && audits(id) === 40, `${Date.now() - t2} ms`)
  ok('choice made while saving', sql(`select count(*) from attendance where lecture_id='${id}' and status='ABSENT'`) === '1')
  await context.close()
}
{ // Two fast taps
  const { page, id, context } = await open(4)
  let requests = 0; page.on('request', (r) => r.url().endsWith('/attendance') && requests++)
  await rest(page).tap()
  await save(page).evaluate((b) => { b.click(); b.click() })
  ok('two taps, one request', await says(page, 'تم حفظ الحضور') && requests === 1 && audits(id) === 40, requests)
  await context.close()
}
{ // 7.13, 7.14
  const a = await open(5), b = await open(5)
  await absent(a.page, 0).tap(); await save(a.page).tap(); await says(a.page, 'تم حفظ الحضور')
  ok('7.8', await says(a.page, 'بقي طلاب بلا تسجيل. عددهم: 39'))
  await rest(b.page).tap(); await save(b.page).tap()
  ok('7.14 conflict', await says(b.page, 'غيّر شخص آخر حضور بعض الطلاب') && audits(a.id) === 1)
  await b.page.screenshot({ path: 'measure/conflict.png' })
  await save(b.page).tap()
  ok('7.14 second save', await says(b.page, 'تم حفظ الحضور') && audits(a.id) === 41, audits(a.id))
  await a.context.close(); await b.context.close()
}
{ // 7.12
  const { page, context, id } = await open(6)
  let dialogs = 0, answer = false
  page.on('dialog', async (d) => { dialogs++; answer ? await d.accept() : await d.dismiss() })
  await page.goto(`/teacher/lectures/other?to=${id}`); await page.getByRole('link', { name: 'open' }).tap(); await rest(page).waitFor()
  await rest(page).tap()
  await page.getByRole('link', { name: 'link' }).tap(); await page.waitForTimeout(500)
  ok('link: stays', dialogs === 1 && page.url().includes(id))
  await page.evaluate(() => history.back()); await page.waitForTimeout(700)
  ok('back: stays', dialogs === 2 && page.url().includes(id), `${dialogs} ${page.url().slice(-20)}`)
  await page.getByRole('button', { name: 'logout' }).tap(); await page.waitForTimeout(500)
  ok('form: stays', dialogs === 3 && page.url().includes(id))
  await page.reload({ timeout: 2000 }).catch(() => {}); ok('reload: asks', dialogs === 4, dialogs)
  ok('choices kept', await says(page, 'حاضر: 40'))
  answer = true; await page.getByRole('link', { name: 'link' }).tap(); await page.waitForURL('**/other'); ok('link: leaves', true)
  await context.close()
}
{ // A link while a save hangs
  const { page, context } = await open(7)
  page.on('dialog', (d) => d.accept())
  await page.route('**/attendance', () => {})
  await rest(page).tap(); await save(page).tap(); const t = Date.now()
  await page.getByRole('link', { name: 'link' }).tap(); await page.waitForURL('**/other', { timeout: 25000 })
  ok('a link works while a save hangs', Date.now() - t < 3000, `${Date.now() - t} ms`)
  await context.close()
}
{ // Session gone
  const { page, context } = await open(8)
  page.on('dialog', (d) => d.accept())
  await rest(page).tap(); await context.clearCookies(); await save(page).tap()
  ok('no session: login page', await page.waitForURL('**/login?expired=1').then(() => true, () => false))
  await context.close()
}
{ // The route itself
  const l = seed.lectures[9], url = `${BASE}/api/lectures/${l.id}/attendance`
  const student = sql('select student_id from enrollments limit 1')
  const body = { lecture: { day: l.day, start: l.start, end: l.end }, choices: [{ id: student, value: 'PRESENT', seen: [null] }], confirmed: [] }
  const call = async (headers, b = body, u = url) => { const r = await fetch(u, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', origin: BASE, cookie: `who=${seed.teacher}:TEACHER`, ...headers }, body: typeof b === 'string' ? b : JSON.stringify(b) }); return `${r.status} ${r.headers.get('cache-control')} ${(await r.text()).slice(0, 110)}` }
  console.log('foreign origin ', await call({ origin: 'https://evil.example' }))
  console.log('no origin      ', await call({ origin: '' }))
  console.log('no session     ', await call({ cookie: '' }))
  console.log('student        ', await call({ cookie: `who=${student}:STUDENT` }))
  console.log('other teacher  ', await call({ cookie: `who=${seed.stranger}:TEACHER` }))
  console.log('claims admin   ', await call({ cookie: `who=${seed.stranger}:ADMIN` }))
  console.log('wrong ID       ', await call({}, body, url.replace(l.id, crypto.randomUUID())))
  console.log('no UUID        ', await call({}, body, url.replace(l.id, 'x')))
  console.log('text/plain     ', await call({ 'content-type': 'text/plain' }))
  console.log('bad JSON       ', await call({}, '{'))
  console.log('more fields    ', await call({}, { ...body, role: 'ADMIN' }))
  console.log('student twice  ', await call({}, { ...body, choices: [body.choices[0], body.choices[0]] }))
  console.log('300 KB         ', await call({}, ' '.repeat(300 * 1024) + JSON.stringify(body)))
  console.log('right          ', await call({}))
  ok('only one entry', audits(l.id) === 1, audits(l.id))
}
await browser.close()
