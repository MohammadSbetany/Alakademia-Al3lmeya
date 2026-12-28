import { visit } from './gw'
const ID = '4106f8e2-e63c-4ef6-9f49-9f1f16a3c582'
const hhmm = (d: Date) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Hebron' }).format(d)
const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron' }).format(d)
await visit('admin', async (r) => {
  await r.goto(`/admin/exams/${ID}`)
  await r.click('إضافة سؤال قبل الامتحان')
  await r.fill('نص السؤال', 'هل راجعت باب الطهارة قبل الامتحان؟')
  await r.click('حفظ: أسئلة قبل الامتحان')
  await r.page.waitForTimeout(800)
  const text = await r.main().innerText()
  const at = text.indexOf('أسئلة قبل الامتحان')
  console.log(text.slice(at, at + 300).replace(/\n+/g, ' | '))
  const now = new Date()
  await r.fill('التاريخ: البداية', ymd(now)); await r.fill('الساعة: البداية', hhmm(new Date(now.getTime() - 2 * 60_000)))
  await r.fill('التاريخ: النهاية', ymd(now)); await r.fill('الساعة: النهاية', hhmm(new Date(now.getTime() + 50 * 60_000)))
  await r.click('حفظ')
  await r.page.waitForTimeout(800)
  if (await r.page.getByRole('dialog').isVisible().catch(() => false)) { await r.dump('warning', 50); await r.click('متابعة') }
  await r.click('نشر الامتحان')
  await r.dump('publish', 50)
  await r.click('نشر الامتحان')
  await r.page.waitForTimeout(800)
  if (await r.page.getByRole('dialog').isVisible().catch(() => false)) { await r.dump('warning 2', 50); await r.click('متابعة').catch(() => {}) }
  await r.dump('published', 300)
})
