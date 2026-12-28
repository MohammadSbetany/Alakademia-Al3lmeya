import { visit } from './gw'
import { answerAll } from './exam'
await visit('student5', async (r) => {
  await r.click('امتحاناتي')
  await r.main().getByRole('link').filter({ hasText: 'امتحان نهائي' }).first().click()
  await r.page.waitForLoadState('networkidle'); await r.page.waitForTimeout(500)
  await r.click('بدء الامتحان')
  await r.page.getByRole('textbox').first().fill('نعم، راجعته')
  await r.click('متابعة إلى الامتحان'); await r.page.waitForTimeout(600)
  await r.click('بدء الامتحان')
  await r.page.waitForTimeout(800)
  await answerAll(r)
  await r.click('إرسال الإجابات'); await r.click('إرسال الإجابات')
  await r.page.waitForTimeout(800)
  await r.dump('sent', 300)
})
// The same phone after a login on another device
import { chromium } from '@playwright/test'
import { BASE, PEOPLE } from './gw'
const other = await chromium.launch()
const context = await other.newContext({ locale: 'ar', extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' } })
const page = await context.newPage()
await page.goto(BASE + '/login')
await page.getByLabel(/^رقم الهاتف/).fill(PEOPLE.student5.phone); await page.getByLabel(/^رقم الهوية/).fill(PEOPLE.student5.id)
await page.getByRole('button', { name: 'تسجيل الدخول' }).click(); await page.waitForURL(/dashboard/)
await other.close()
const first = await chromium.launch()
const old = await first.newContext({ viewport: { width: 360, height: 740 }, locale: 'ar', extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' }, storageState: import.meta.dirname + '/state-student5.json' })
const oldPage = await old.newPage()
await oldPage.goto(BASE + '/student/grades'); await oldPage.waitForLoadState('networkidle')
console.log('old phone: ' + new URL(oldPage.url()).pathname + new URL(oldPage.url()).search + ' | ' + (await oldPage.locator('body').innerText()).replace(/\n+/g, ' | ').slice(0, 300))
await oldPage.screenshot({ path: import.meta.dirname + '/shots/s17-session-ended.png' })
await first.close()
