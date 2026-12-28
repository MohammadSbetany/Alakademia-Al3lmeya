import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('تسميع الحزب')
  await r.dump('recitation admin page')
  await r.controls(r.main())
  await r.shot('a14-recitation')
  await r.click('الحزب المطلوب لكل فصل')
  await r.dump('required hizb open')
  await r.controls(r.main())
  await r.shot('a14-hizb-open')
})
