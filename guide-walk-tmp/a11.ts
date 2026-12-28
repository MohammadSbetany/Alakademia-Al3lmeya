import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الحسابات')
  await r.click('السجل الأكاديمي: خالد سلامة')
  await r.click('إضافة مادة')
  await r.dump('add subject page')
  await r.controls(r.main())
  await r.select('العام الأكاديمي', '2026-2027')
  await r.click('عرض')
  await r.dump('after show')
  await r.controls(r.main())
  await r.shot('a11-add-subject')
})
