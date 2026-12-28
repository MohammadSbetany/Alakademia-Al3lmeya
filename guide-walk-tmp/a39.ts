import { visit } from './gw'
await visit('admin', async (r) => {
  const text = await r.main().innerText()
  console.log(text.replace(/\n+/g, ' | ').slice(0, 900))
  await r.click('طلاب بانتظار قرار الإدارة')
  await r.dump('decisions page', 700)
  await r.click('الحسابات')
  await r.click('السجل الأكاديمي: خالد سلامة')
  await r.dump('khaled record', 1500)
  await r.controls(r.main())
  await r.shot('a39-khaled-record')
})
