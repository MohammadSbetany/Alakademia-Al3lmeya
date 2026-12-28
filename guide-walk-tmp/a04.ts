import { visit } from './gw'
await visit('admin', async (r) => {
  await r.dump('dashboard after the year', 300)
  await r.click('المواد')
  await r.dump('subjects empty', 600)
  for (const name of ['الفقه', 'العقيدة', 'السيرة']) {
    await r.fill('اسم المادة', name)
    await r.click('إضافة مادة')
  }
  await r.dump('subjects', 900)
  await r.controls(r.main())
  await r.shot('a04-subjects')
  // Step 3
  await r.click('الرئيسية')
  await r.dump('dashboard after subjects', 300)
  await r.click('الصفوف')
  await r.dump('classes empty', 600)
  await r.click('إنشاء صف')
  await r.dump('create class')
  await r.controls(r.main())
  await r.shot('a04-create-class')
})
