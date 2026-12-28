import { visit } from './gw'
await visit('student', async (r) => {
  await r.click('الاختبارات التدريبية')
  await r.click('عرض النتيجة').catch(async () => { await r.page.getByRole('link', { name: /عرض النتيجة/ }).click(); await r.page.waitForURL(/result/) })
  await r.click('الإبلاغ عن خطأ', { nth: 1 })
  await r.fill('ما الخطأ في السؤال؟', 'الخيار ب والخيار د متشابهان')
  await r.click('إرسال الإبلاغ')
  await r.page.waitForTimeout(1000)
  const text = await r.main().innerText()
  console.log(text.slice(text.indexOf('السؤال 2 من 5'), text.indexOf('السؤال 3 من 5')).replace(/\n+/g, ' | '))
})
await visit('admin', async (r) => {
  await r.click('الإبلاغات عن الأسئلة')
  await r.dump('reports', 900)
  await r.controls(r.main())
  await r.shot('a31-reports')
})
