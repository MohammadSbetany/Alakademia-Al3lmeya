import { readFileSync, appendFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { chromium } from '@playwright/test'
const w = JSON.parse(readFileSync('live/world.json', 'utf8')), U = 'http://localhost:3207', link = `${U}/exams/${w.midterm}`
const db = new pg.Client(process.env.DATABASE_URL); await db.connect()
const one = async (sql, ...p) => (await db.query(sql, p)).rows
let bad = 0
const check = (name, ok, extra = '') => { if (!ok) bad++; const line = `${ok ? 'ok ' : 'BAD'} ${name}${extra && `: ${extra}`}`; appendFileSync('measurements.txt', line + '\n'); console.log(line) }
appendFileSync('measurements.txt', '\n--- browser, Chromium, 360 x 640\n')
// Playwright switches the memory of the back button off. Here it must be on
const browser = await chromium.launch({ ignoreDefaultArgs: ['--disable-back-forward-cache'] })
const device = () => browser.newContext({ viewport: { width: 360, height: 640 }, extraHTTPHeaders: { 'x-real-ip': '10.1.1.1' } })
const sees = (p, text, timeout = 8000) => p.getByText(text).first().waitFor({ timeout }).then(() => true, () => false)
const login = async (p, n, id = `9${String(n).padStart(8, '0')}`) => {
  await p.locator('input[name=phoneNumber]').fill(`0590${String(n).padStart(6, '0')}`); await p.locator('input[name=idNumber]').fill(id)
  await p.getByRole('button', { name: 'دخول' }).or(p.locator('button[type=submit]')).first().click()
}
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
try {
  // ---- The link without a session
  const raw = async (id) => (await (await fetch(`${U}/exams/${id}`, { redirect: 'follow' })).text()).replaceAll(id, 'ID').replace(/nonce="[^"]*"|nonce\\":\\"[^"\\]*/g, '').replace(/[\w-]{20,}/g, '')
  const other = randomUUID()
  const [r1, r2] = [await raw(w.midterm), await raw(other)]
  check('17.9 the same response for a real and an unknown ID', r1 === r2, `${r1.length} characters`)
  const a = await device(), p = await a.newPage()
  await p.goto(`${U}/login?exam=${encodeURIComponent('https://example.org/x')}`)
  check('17.5 another address is ignored', await p.locator('input[name=exam]').count() === 0)
  await p.goto(link); check('17.4 the link opens the login', p.url().includes('/login?exam='))
  await login(p, 0, '911111111'); await p.locator('[role=alert]').filter({ hasText: /\S/ }).first().waitFor()
  await login(p, 0); await p.waitForURL(link)
  check('17.4 after a wrong try, the login returns to the exam', true)
  check('2.2 page before the start fits 360 px', await sees(p, 'لك محاولة واحدة') && await fits(p))

  // ---- Start on 1.6 Mbps
  const cdp = await a.newCDPSession(p); await cdp.send('Network.enable'); await cdp.send('Network.clearBrowserCache')
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 90_000 })
  await p.getByRole('button', { name: 'بدء الامتحان' }).click()
  const t0 = Date.now(); await p.getByRole('dialog').getByRole('button', { name: 'بدء الامتحان' }).click()
  await p.getByRole('radio').first().waitFor(); const took = Date.now() - t0
  check('4.10 first of 50 questions at 1.6 Mbps', took < 5000, `${took} ms`)
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  const [att] = await one('select id, ends_at from exam_attempts where student_id = $1', w.students[0].id)
  const answers = async (id = att.id) => (await one('select count(*)::int n from exam_answers where attempt_id = $1', id))[0].n

  // ---- Keyboard, layout
  await p.getByRole('radio').first().focus(); await p.keyboard.press('Space'); await p.keyboard.press('ArrowDown')
  await p.waitForFunction(() => document.querySelector('[data-save]').textContent === 'تم الحفظ')
  check('15.2 arrow keys choose and save', await p.getByRole('radio').nth(1).isChecked() && await answers() === 1)
  check('4.3 exam fits 360 px', await fits(p)); await p.screenshot({ path: 'live/exam-360.png' })
  await p.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  check('15.6 text of 200%', await fits(p)); await p.screenshot({ path: 'live/exam-200.png' })
  await p.evaluate(() => { document.documentElement.style.fontSize = '' })
  const shown = await p.getByRole('timer').innerText(), left = (new Date(att.ends_at) - Date.now()) / 1000, [h, m, s] = shown.match(/(?:(\d+):)?(\d+):(\d+)$/).slice(1).map((x) => Number(x ?? 0))
  check('3.3 the timer', Math.abs(h * 3600 + m * 60 + s - left) <= 2, `${shown.replace(/\D*/, '')}, really ${left.toFixed(1)} s`)

  await p.getByRole('button', { name: 'كل الأسئلة' }).click(); await p.getByRole('button', { name: /^10 / }).click()
  check('4.4, 15.5 the list opens a question and moves the focus', await p.evaluate(() => document.activeElement.textContent.includes('السؤال 10 من 50')))
  await p.getByRole('button', { name: 'إرسال الإجابات' }).click(); await p.getByRole('button', { name: 'اذهب إلى أول سؤال بلا إجابة' }).click()
  check('7.2 link to the first missing answer', await p.evaluate(() => document.activeElement.textContent.includes('السؤال 2 من 50')))
  await p.getByRole('button', { name: 'السابق' }).click()

  // ---- Lost connection, closed page
  await a.setOffline(true)
  for (let i = 0; i < 3; i++) { await p.getByRole('button', { name: 'التالي' }).click(); await p.getByRole('radio').nth(i).click() }
  check('6.1 text without a connection', await sees(p, 'عددها: 3')); check('4.1 next question without a connection', await sees(p, 'السؤال 4 من 50'))
  await p.close({ runBeforeUnload: false }); await a.setOffline(false)
  const p2 = await a.newPage(); await p2.goto(`${U}/student/dashboard`)
  check('1.6 dashboard offers to continue', await sees(p2, 'لديك امتحان جارٍ'))
  await p2.getByText('متابعة الامتحان').click(); await p2.getByRole('radio').first().waitFor()
  await p2.waitForFunction(() => document.querySelector('[data-save]').textContent === 'تم الحفظ')
  check('6.3 choices of the closed page are saved', await answers() === 4); check('6.5 opens the first question without an answer', await sees(p2, 'السؤال 5 من 50'))
  check('6.4 nothing stays on the device', await p2.evaluate(() => Object.keys(localStorage).length) === 0)

  // ---- Two tabs
  const p3 = await a.newPage(); await p3.goto(`${link}/attempt`); await p3.getByRole('radio').first().waitFor()
  await p2.getByRole('radio').nth(2).click()
  check('6.7 the older page stops', await sees(p2, 'فُتح الامتحان في صفحة أخرى')); check('6.7 and saves nothing', await answers() === 4)
  await p2.getByRole('button', { name: 'المتابعة هنا' }).click(); await p2.getByRole('radio').first().waitFor()
  await p2.waitForFunction(() => document.querySelector('[data-save]').textContent === 'تم الحفظ')
  check('6.7 "continue here" sends its choice', await answers() === 5)

  // ---- Another device with the same two numbers
  const b = await device(), q = await b.newPage(); await q.goto(link); await login(q, 0); await q.waitForURL(link)
  await q.getByText('متابعة الامتحان').click(); await q.getByRole('radio').first().waitFor()
  await p2.getByRole('button', { name: 'التالي' }).click(); await p2.getByRole('radio').first().click()
  check('6.8 the first device shows the end of its session and stays', await sees(p2, 'انتهت صلاحية الجلسة') && p2.url().includes('/attempt'))
  const log = await one(`select action, ip_address, details from audit_logs where user_id = $1 and action like 'exam_attempt%' order by created_at`, w.students[0].id)
  check('P1 the audit log has the new login', log.map((l) => l.action).join() === 'exam_attempt_started,exam_attempt_continued', log.map((l) => l.ip_address).join())
  await p2.getByRole('link', { name: 'تسجيل الدخول' }).click(); await p2.waitForURL('**/login**'); await login(p2, 0); await p2.waitForURL(link)
  await p2.getByText('متابعة الامتحان').click(); await p2.getByRole('radio').first().waitFor()
  await p2.waitForFunction(() => document.querySelector('[data-save]').textContent === 'تم الحفظ')
  check('6.8 its choice is saved after the login', await answers() === 6)

  // ---- Submitting, back button
  await p2.getByRole('button', { name: 'إرسال الإجابات' }).click(); check('7.2 number of missing answers', await sees(p2, 'أسئلة بلا إجابة. عددها: 44'))
  await a.setOffline(true); await p2.getByRole('dialog').getByRole('button', { name: 'إرسال الإجابات' }).click()
  check('7.4 submission without a connection', await sees(p2, 'تعذّر الإرسال')); await a.setOffline(false)
  await p2.getByRole('dialog').getByRole('button', { name: 'إرسال الإجابات' }).click(); check('7.3 confirmation', await sees(p2, 'تظهر النتيجة بعد انتهاء'))
  await p2.goto(link); await p2.goBack(); await p2.waitForTimeout(1500)
  check('13.5 back button after the end shows no question', await p2.getByRole('radio').count() === 0)

  // ---- Second student: the back button while the exam runs, and the exam that opens by itself
  const c = await device(), r = await c.newPage(); await r.goto(`${U}/exams/${w.final}`); await login(r, 1); await r.waitForURL(`${U}/exams/${w.final}`)
  const early = await r.getByRole('button', { name: 'بدء الامتحان' }).count()
  const [{ starts_at }] = await one('select starts_at from exams where id = $1', w.final)
  await r.getByRole('button', { name: 'بدء الامتحان' }).waitFor({ timeout: 60_000 })
  check('2.6 the button appears without a reload', early === 0 && Date.now() - starts_at < 5000, `${early === 0 ? '' : 'it was there already, '}${Date.now() - starts_at} ms after the start`)
  await r.getByRole('button', { name: 'بدء الامتحان' }).click(); check('18.1 questions before the exam', await sees(r, 'قبل الامتحان'))
  await r.getByRole('button', { name: 'متابعة إلى الامتحان' }).click(); check('18.3 required', await sees(r, 'أجب عن الأسئلة المطلوبة'))
  await r.getByRole('textbox').fill('جيد'); await r.getByRole('button', { name: 'متابعة إلى الامتحان' }).click()
  await r.getByRole('dialog').getByRole('button', { name: 'بدء الامتحان' }).click(); await r.getByRole('radio').first().waitFor()
  await r.getByRole('radio').first().click(); await r.waitForFunction(() => document.querySelector('[data-save]').textContent === 'تم الحفظ')
  await c.setOffline(true); await r.getByRole('button', { name: 'التالي' }).click(); await r.getByRole('radio').first().click()
  check('7.6 the end without a connection', await sees(r, 'انتهى وقت الامتحان', 65_000))
  await c.setOffline(false); check('7.7 the lost answer', await sees(r, 'لم تصل قبل نهاية الوقت ولن تُحتسب. عددها: 1', 15_000))
  const [end] = await one('select id, end_kind from exam_attempts where student_id = $1', w.students[1].id)
  check('3.6 the late answer changed nothing', await answers(end.id) === 1 && end.end_kind === null)
} catch (e) { check('the script', false, String(e).slice(0, 600)) }
await browser.close(); await db.end()
console.log(bad === 0 ? 'all ok' : `${bad} bad`)
