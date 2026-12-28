import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الإبلاغات عن الأسئلة')
  await r.click('تمت المراجعة')
  await r.click('تمت المراجعة')
  await r.dump('after reviewed', 300)
  await r.click('الرئيسية')
  await r.click('النتائج الجاهزة')
  await r.dump('ready results', 700)
  await r.controls(r.main())
  await r.shot('a32-ready-results')
})
