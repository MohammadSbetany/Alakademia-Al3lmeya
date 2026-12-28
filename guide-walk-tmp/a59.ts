import { chromium } from '@playwright/test'
import { BASE, PEOPLE, Reader, visit } from './gw'
async function attempt(phone: string, id: string, label: string, remember = false) {
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: 'ar', timezoneId: 'Asia/Hebron', extraHTTPHeaders: { 'x-real-ip': '127.0.0.1' } })
  const page = await context.newPage()
  const r = new Reader(page, 'student5')
  await r.goto('/login')
  if (label === 'first') { await r.dump('login page', 600); await r.controls(); await r.shot('a59-login-page') }
  await page.getByLabel(/^رقم الهاتف/).fill(phone)
  await page.getByLabel(/^رقم الهوية/).fill(id)
  if (remember) await page.getByLabel('تذكرني').check()
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click()
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(700)
  const alert = await page.getByRole('alert').allInnerTexts().catch(() => [])
  console.log(`${label}: ${new URL(page.url()).pathname} | alerts: ${JSON.stringify(alert.filter(Boolean))}`)
  if (label === 'first' || label === 'locked' || label === 'inactive') await r.shot(`a59-login-${label}`, { full: false })
  const cookies = await context.cookies()
  if (remember) console.log('cookies: ' + cookies.map((c) => `${c.name} expires in days ${c.expires > 0 ? Math.round((c.expires - Date.now() / 1000) / 86400) : 'session'}`).join(', '))
  await browser.close()
}
const huda = PEOPLE.student5
await attempt(huda.phone, '731112088', 'first')
for (let i = 2; i <= 5; i++) await attempt(huda.phone, '731112088', `wrong ${i}`)
await attempt(huda.phone, '731112088', 'locked')
await attempt(huda.phone, huda.id, 'right numbers after the lock of the wrong pair', true)
// admin deactivates Huda
await visit('admin', async (r) => {
  await r.click('الحسابات')
  await r.click('إلغاء التفعيل: هدى ناصر')
  await r.dump('deactivate', 200)
  await r.shot('a59-deactivate-dlg', { full: false })
  await r.controls(r.page.getByRole('dialog'))
})
