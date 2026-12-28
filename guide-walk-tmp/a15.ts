import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('تسميع الحزب')
  await r.click('الحزب المطلوب لكل فصل')
  await r.fill('السنة الأولى · الفصل الأول', '1')
  await r.click('حفظ: السنة الأولى · الفصل الأول').catch(() => r.click('حفظ'))
  await r.dump('hizb saved', 400)
  await r.fill('السنة الأولى · الفصل الثاني', '2، 3')
  await r.click('حفظ', { nth: 1 })
  await r.dump('hizb saved 2', 400)
  // Lectures
  await r.click('الصفوف')
  await r.click('السنة الأولى صباحي')
  await r.click('المعلمون والطلاب')
  await r.click('إضافة محاضرات أسبوعية')
  await r.dump('weekly lectures form')
  await r.controls(r.main())
  await r.shot('a15-weekly-form')
})
