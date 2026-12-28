import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('حالة الموقع')
  await r.dump('site status', 1800)
  await r.click('الرئيسية')
  // Guide: «الأعوام الأكاديمية», go down to «عام أكاديمي جديد»
  await r.click('الأعوام الأكاديمية')
  await r.dump('academic years, empty')
  await r.controls(r.main())
  await r.see('عام أكاديمي جديد')
  await r.shot('a02-years-empty')
})
