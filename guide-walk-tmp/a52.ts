import { visit, PEOPLE } from './gw'
await visit('admin', async (r) => {
  await r.click('الحسابات'); await r.click('إنشاء حساب')
  await r.fill('الاسم الكامل', PEOPLE.student5.fullName); await r.fill('رقم الهاتف', PEOPLE.student5.phone); await r.fill('رقم الهوية', PEOPLE.student5.id)
  await r.select('الدور', 'طالب'); await r.click('إنشاء حساب'); await r.see(/تم إنشاء حساب/)
  await r.click('الصفوف'); await r.click('السنة الأولى مسائي')
  await r.click('إضافة طلاب'); await r.check('هدى ناصر'); await r.click('إضافة طلاب')
  await r.page.waitForTimeout(1000)
  if (await r.page.getByRole('dialog').isVisible()) { console.log('--- warning:\n' + (await r.page.getByRole('dialog').innerText())); await r.click('متابعة') }
  await r.click('العودة إلى الصف')
  const text = await r.main().innerText()
  console.log(text.slice(text.indexOf('الطلاب\n')).replace(/\n+/g, ' | ').slice(0, 500))
  await r.click('أُضيف بالخطأ')
  await r.dump('by mistake dialog', 30)
  await r.controls(r.page.getByRole('dialog'))
  await r.shot('a52-by-mistake', { full: false })
})
