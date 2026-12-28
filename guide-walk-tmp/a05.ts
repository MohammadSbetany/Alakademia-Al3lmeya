import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الصفوف')
  await r.click('إنشاء صف')
  await r.fill('اسم الصف', 'السنة الأولى صباحي')
  await r.select('العام الأكاديمي', '2026-2027')
  await r.select('السنة الدراسية', 'السنة الأولى')
  await r.click('إضافة مادة إلى الفصل الأول')
  await r.dump('after add subject to semester 1', 1200)
  await r.controls(r.main())
  await r.shot('a05-create-class-subject')
})
