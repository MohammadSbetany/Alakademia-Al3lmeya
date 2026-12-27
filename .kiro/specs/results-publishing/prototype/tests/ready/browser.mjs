import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
const live = JSON.parse(readFileSync('live.json', 'utf8')), port = 3139, base = `http://localhost:${port}`
const sql = (q) => execFileSync('psql', ['postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_results_live', '-qAtc', q], { encoding: 'utf8' }).trim()
const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP insecure.test 127.0.0.1`] })
let bad = 0
const check = (name, ok, more = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, more) }
async function open(role, { host = 'localhost', width = 360, init, permissions } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 740 }, deviceScaleFactor: 2, acceptDownloads: true, permissions })
  if (role) await context.addCookies([{ name: 'session', value: live.sessions[role], domain: host, path: '/', httpOnly: true }])
  if (init) await context.addInitScript(init)
  const page = await context.newPage(), errors = [], outside = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(String(e)))
  await page.route('**/admin/accounts*', (r) => r.fulfill({ body: '' })) // The lab does not have this page of spec 1
  page.on('request', (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && !['localhost', '127.0.0.1', 'insecure.test'].includes(u.hostname)) outside.push(r.url()) })
  return { context, page, errors, outside, url: (path) => `http://${host}:${port}${path}` }
}
const list = '/admin/ready-results', exam = (id) => `${list}/${id}`
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

{ // The list on a phone and on a computer
  const p = await open('admin'); await p.page.goto(p.url(list)); await p.page.screenshot({ path: 'shots/list-360.png', fullPage: true })
  check('list: 4 exams, no sideways scrolling', (await p.page.locator('article').count()) === 4 && (await wide(p.page)) <= 0)
  await p.page.goto(p.url(`${list}?class=${live.classId}`)); await p.page.screenshot({ path: 'shots/class-360.png', fullPage: true })
  const small = await p.page.evaluate(() => [...document.querySelectorAll('main a, main button, main select, main summary')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 43.9).map((e) => e.textContent))
  check('every target is 44 px high', small.length === 0, small.join('|')); check('no console error', p.errors.length === 0, p.errors.join('\n')); check('no request to another site', p.outside.length === 0)
  const d = await open('admin', { width: 1280 }); await d.page.goto(d.url(`${list}?class=${live.classId}`)); await d.page.screenshot({ path: 'shots/class-1280.png', fullPage: true })
  await p.context.close(); await d.context.close()
}
{ // The file: all pages, under the real CSP, and only the near ones have a picture
  const p = await open('admin'); await p.page.goto(p.url(exam(live.tafsir.final)))
  await p.page.locator('canvas').first().waitFor(); await p.page.waitForFunction(() => document.querySelector('canvas').width > 300)
  await p.page.waitForTimeout(1500); await p.page.locator('canvas').first().scrollIntoViewIfNeeded(); await p.page.waitForTimeout(800); await p.page.screenshot({ path: 'shots/file-360.png' })
  { const d = await open('admin', { width: 1280 }); await d.page.goto(d.url(exam(live.tafsir.final))); await d.page.waitForFunction(() => document.querySelector('canvas')?.width > 300); await d.page.waitForTimeout(1500); await d.page.locator('canvas').first().screenshot({ path: 'shots/file-1280.png' }); await d.context.close() }
  const drawn = () => p.page.evaluate(() => [...document.querySelectorAll('canvas')].map((c) => c.width > 300))
  const a = await drawn(); await p.page.locator('canvas').last().scrollIntoViewIfNeeded(); await p.page.waitForTimeout(1500); const b = await drawn()
  check('preview: all pages, few pictures', a.length > 8 && a[0] && !a.at(-1) && !b[0] && b.at(-1), `${a.length} pages, ${a.filter(Boolean).length} then ${b.filter(Boolean).length} drawn`)
  check('no console error with the file', p.errors.length === 0, p.errors.join('\n')); await p.context.close()
}
const wanted = async (page) => (await page.locator('section p[dir=rtl]').first().evaluate((e) => e.textContent))
for (const host of ['localhost', 'insecure.test']) { // Copying with and without HTTPS
  const p = await open('admin', { host, permissions: host === 'localhost' ? ['clipboard-read', 'clipboard-write'] : [] }); await p.page.goto(p.url(`${exam(live.midterm)}?class=${live.classId}`))
  const secure = await p.page.evaluate(() => [isSecureContext, Boolean(navigator.clipboard), Boolean(navigator.share)])
  await p.page.getByRole('button', { name: 'نسخ', exact: true }).click(); await p.page.getByText('تم النسخ').waitFor()
  await p.page.evaluate(() => { const t = document.createElement('textarea'); t.id = 'paste'; document.body.append(t); t.focus() }); await p.page.keyboard.press('ControlOrMeta+V')
  const pasted = await p.page.locator('#paste').inputValue(), text = await wanted(p.page)
  check(`copy on ${host}`, pasted === text && text.startsWith('\u200Fالسلام'), `secure, clipboard, share: ${secure}`)
  check('a long message has no link', (await p.page.locator('a[href^="https://wa.me"]').count()) === 0)
  await p.page.getByRole('button', { name: 'مشاركة في واتساب' }).last().click(); await p.page.getByText('الرسالة طويلة، فتم نسخها').waitFor(); check(`long message without a share window on ${host}`, true)
  if (host === 'insecure.test') { // The file is saved instead
    await p.page.getByRole('button', { name: 'تحميل' }).waitFor(); const [d] = await Promise.all([p.page.waitForEvent('download'), p.page.getByRole('button', { name: 'مشاركة في واتساب' }).first().click()])
    check('the file is saved with its name', d.suggestedFilename() === 'الفقه - امتحان نصفي - 2026-2027.pdf', d.suggestedFilename()); await p.page.getByText('نُزّل الملف على جهازك').waitFor()
  }
  await p.context.close()
}
{ // Copying is refused: the text is selected
  const p = await open('admin', { host: 'insecure.test', init: () => { document.execCommand = () => false } }); await p.page.goto(p.url(`${exam(live.midterm)}?class=${live.classId}`))
  await p.page.getByRole('button', { name: 'نسخ', exact: true }).click(); await p.page.getByText('تعذّر النسخ').waitFor()
  check('refused: the whole text is selected', (await p.page.evaluate(() => getSelection().toString())).replace(/\s+$/, '').length > 200); await p.context.close()
}
{ // A short message is a link, without the address of the page
  const p = await open('admin'); await p.page.goto(p.url(`${exam(live.final)}?class=${live.classId}`)); const a = p.page.locator('a[href^="https://wa.me"]')
  const href = await a.getAttribute('href'); check('short message: a normal link', new URL(href).searchParams.get('text') === (await wanted(p.page)) && href.length <= 2000 && (await a.getAttribute('rel')).includes('noreferrer') && (await a.getAttribute('target')) === '_blank', `${href.length} characters`); await p.context.close()
}
for (const kind of ['ok', 'closed', 'broken', 'no-files']) { // The share window
  const p = await open('admin', { init: `window.calls = []; Object.defineProperty(navigator, 'canShare', { value: (d) => ${kind !== 'no-files'} });
    Object.defineProperty(navigator, 'share', { value: (d) => { calls.push({ keys: Object.keys(d), text: d.text, file: d.files?.[0] && [d.files[0].name, d.files[0].type, d.files[0].size], active: navigator.userActivation.isActive }); ${kind === 'closed' ? "return Promise.reject(new DOMException('x', 'AbortError'))" : kind === 'broken' ? "return Promise.reject(new DOMException('x', 'NotAllowedError'))" : 'return Promise.resolve()'} } })` })
  await p.page.goto(p.url(`${exam(live.midterm)}?class=${live.classId}`)); await p.page.getByRole('button', { name: 'تحميل' }).waitFor()
  let saved = 0; p.page.on('download', () => saved++)
  await p.page.getByRole('button', { name: 'مشاركة في واتساب' }).first().click(); await p.page.waitForTimeout(500)
  await p.page.getByRole('button', { name: 'مشاركة في واتساب' }).last().click(); await p.page.waitForTimeout(500)
  const calls = await p.page.evaluate(() => window.calls), said = (await p.page.locator('[role=status]').allTextContents()).filter(Boolean).join(' | '), text = await wanted(p.page)
  const file = calls.find((c) => c.file), long = calls.find((c) => c.text)
  check(`share window ${kind}`, long.text === text && long.keys.join() === 'text' && calls.every((c) => c.active) && (kind === 'no-files' ? !file && saved === 1 : file.keys.join() === 'files' && file.file[1] === 'application/pdf' && saved === (kind === 'broken' ? 1 : 0)) && (['ok', 'closed'].includes(kind) ? said === '' : said !== ''), said)
  await p.context.close()
}
{ // 5.3: a change while the page is open
  const p = await open('admin'); await p.page.goto(p.url(`${exam(live.final)}?class=${live.classId}`)); await p.page.getByRole('button', { name: 'تحميل' }).waitFor()
  let files = 0; p.page.on('request', (r) => r.url().endsWith('/answers') && files++)
  const back = () => p.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))), before = await wanted(p.page)
  await back(); await p.page.waitForTimeout(1500); check('nothing changed: nothing is loaded again', files === 0 && (await p.page.getByText('تغيّرت النتائج. راجع').count()) === 0)
  sql(`UPDATE users SET full_name = 'اسم جديد' WHERE id = '${live.student.id}'`); await back(); await p.page.getByText('تغيّرت النتائج. راجع').waitFor()
  check('a new name: another message, the same file', (await wanted(p.page)).includes('اسم جديد') && !before.includes('اسم جديد') && files === 0)
  sql(`UPDATE exam_questions SET state = 'REMOVED' WHERE exam_id = '${live.final}' AND position = 2`); const t = Date.now(); await p.page.waitForRequest((r) => r.url().endsWith('/answers'), { timeout: 60_000 }); await p.page.getByRole('button', { name: 'تحميل' }).waitFor()
  check('a removed question: a new file by itself, without coming back', files === 1, `${Math.round((Date.now() - t) / 1000)} s`)
  sql(`UPDATE exams SET cancelled_at = now() WHERE id = '${live.final}'`); await back(); await p.page.getByText('نتائج هذا الامتحان غير جاهزة').waitFor(); check('a cancelled exam goes away', (await p.page.locator('canvas, article').count()) === 0)
  sql(`UPDATE exams SET cancelled_at = NULL WHERE id = '${live.final}'`); await p.context.close()
}
{ // The file cannot be made: the messages stay
  const p = await open('admin'); await p.page.route('**/answers', (r) => r.abort()); await p.page.goto(p.url(`${exam(live.midterm)}?class=${live.classId}`)); await p.page.getByText('تعذّر إعداد الملف. حاول مرة أخرى').waitFor()
  await p.page.unroute('**/answers'); await p.page.getByRole('button', { name: 'إعادة المحاولة' }).click(); await p.page.getByRole('button', { name: 'تحميل' }).waitFor(); check('try again works', true); await p.context.close()
}
{ // Roles
  const paths = [list, exam(live.midterm), exam('00000000-0000-4000-8000-000000000000'), `/api/ready-results/${live.midterm}/answers`, '/api/ready-results/x/answers', `/api/ready-results/marks?exam=${live.midterm}`]
  for (const [role, to] of [['teacher', '/403'], ['student', '/403'], [null, '/login']]) {
    const p = await open(role); let fine = true
    for (const path of paths) { const r = await p.context.request.get(p.url(path), { maxRedirects: 0 }), body = await r.text(); if (r.status() !== 307 || r.headers().location !== to || /الشريف|الفقه|%PDF/.test(body)) { fine = false; console.log(path, r.status(), r.headers().location) } }
    check(`${role ?? 'visitor'}: only ${to}`, fine); await p.context.close()
  }
  const p = await open('admin'); const status = async (path) => { await p.page.goto(p.url(path)); return p.page.locator('main').innerText() }
  check('an additional exam does not exist here', (await status(exam(live.additional))).includes('الصفحة غير موجودة')); check('a class of another exam', (await status(`${exam(live.midterm)}?class=${live.offering}`)).includes('الصفحة غير موجودة'))
  // Logged out in another tab
  const other = await p.context.newPage(); await p.page.goto(p.url(exam(live.midterm))); await other.goto(p.url(list)); await other.getByRole('button', { name: 'تسجيل الخروج' }).click(); await other.waitForURL('**/login**')
  await p.page.waitForURL('**/login**', { timeout: 10_000 }); check('after logout the open page goes to the login', true); await p.context.close()
}
await browser.close(); console.log(bad ? `${bad} FAILED` : 'all fine'); process.exit(bad ? 1 : 0)
