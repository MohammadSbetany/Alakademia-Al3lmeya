import { visit } from './gw'
await visit('admin', async (r) => {
  // 5. من «الصفوف» افتحوا الصف، ثم اضغطوا «المعلمون والطلاب» عند المادة
  await r.click('الصفوف')
  await r.dump('classes list', 700)
  await r.controls(r.main())
  await r.click('السنة الأولى صباحي')
  await r.click('المعلمون والطلاب')
  await r.dump('offering page')
  await r.controls(r.main())
  await r.shot('a08-offering-page')
})
