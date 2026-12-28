import { visit } from './gw'
await visit('student3', async (r) => {
  await r.click('امتحاناتي')
  await r.click('امتحان نصفي - الفقه')
  await r.click('طلب امتحان تعويضي')
  await r.fill('سبب الطلب', 'كنت مريضًا يوم الامتحان')
  await r.click('إرسال الطلب')
  await r.dump('request sent', 700)
  await r.see('حالة الطلب')
  await r.shot('s08-request-sent')
})
await visit('admin', async (r) => {
  await r.dump('admin dashboard next day', 900)
  await r.click('طلبات الامتحانات التعويضية')
  await r.dump('makeup requests', 900)
  await r.controls(r.main())
  await r.shot('a28-makeup-requests')
})
