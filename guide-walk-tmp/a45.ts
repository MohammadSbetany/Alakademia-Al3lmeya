import { visit } from './gw'
await visit('admin', async (r) => {
  console.log((await r.main().innerText()).replace(/\n+/g, ' | ').slice(0, 700))
  await r.click('إصدار العلامات'); await r.click('ملخص آخر إصدار')
  await r.dump('last release summary', 900)
  await r.shot('a45-last-release')
  await r.click('الرئيسية'); await r.click('طلاب بانتظار صف جديد')
  await r.dump('waiting for class', 900)
  await r.controls(r.main())
  await r.shot('a45-waiting')
  await r.click('الحسابات'); await r.click('السجل الأكاديمي: سارة حمدان')
  await r.dump('sara record', 900)
})
