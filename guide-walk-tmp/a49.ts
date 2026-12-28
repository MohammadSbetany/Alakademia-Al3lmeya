import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('طلاب بانتظار قرار الإدارة')
  await r.click('تسجيل نتيجة السنة')
  await r.dump('record year result page', 1200)
  await r.controls(r.main())
  await r.shot('a49-year-result-page')
  await r.check(/مريم عودة/)
  await r.check('ناجح: ينتقل إلى السنة التالية')
  await r.click('تسجيل نتيجة السنة')
  await r.page.waitForTimeout(1500)
  await r.dump('after record', 900)
  await r.shot('a49-after-record')
})
