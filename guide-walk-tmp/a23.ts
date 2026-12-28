import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('المحاضرات')
  await r.click('الفقه، الاثنين، 28 كانون الأول 2026، 8:00 م – 9:00 م')
  await r.click('تراجع')
  await r.click('إعادة المحاضرة')
  await r.dump('undone', 300)
  await r.click('تعديل الموعد')
  await r.dump('edit time', 600)
  await r.controls(r.main())
  await r.click('العودة إلى المحاضرة').catch((e) => console.log(e.message.slice(0, 200)))
  await r.click('أُضيفت بالخطأ')
  await r.dump('by mistake dialog', 40)
  await r.click('رجوع')
  // the offering page: single lecture
  await r.click('المعلمون والطلاب')
  await r.click('إضافة محاضرة')
  await r.dump('single lecture form', 500)
})
