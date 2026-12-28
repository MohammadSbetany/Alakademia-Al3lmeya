import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الصفوف'); await r.click('السنة الثانية صباحي')
  await r.click('إضافة مادة إلى الفصل الثاني')
  await r.dump('add subject to class page', 700)
  await r.controls(r.main())
  await r.select('المادة', 'العقيدة')
  await r.dump('after choosing', 700)
  await r.controls(r.main())
  await r.shot('a46-add-subject-to-class')
})
