import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الامتحانات')
  await r.page.getByRole('link', { name: /امتحان نصفي جارٍ/ }).click()
  await r.page.waitForURL(/exams\/15cc/)
  await r.controls(r.main())
  for (const text of ['مشاركة في واتساب', 'تصحيح السؤال', 'حذف من الامتحان', 'إعطاء امتحان تعويضي', 'إلغاء الامتحان', 'أسئلة قبل الامتحان']) await r.see(text)
  await r.shot('a25-exam-running')
})
