import { visit } from './gw'
const EXAM = '/teacher/exams/4106f8e2-e63c-4ef6-9f49-9f1f16a3c582'
await visit('teacher', async (r) => {
  await r.goto(EXAM + '/questions/add')
  await r.check('اختيار السؤال: في أي شهر يجب الصيام على المسلمين؟')
  await r.click('إضافة الأسئلة المختارة')
  await r.dump('after add', 300)
  await r.goto('/')
  await r.click('بنك الأسئلة'); await r.click('الفقه')
  await r.click('فتح السؤال: في أي شهر يجب الصيام على المسلمين؟')
  await r.click('تعديل')
  await r.dump('edit question', 500)
  await r.controls(r.main())
  await r.fill('نص السؤال', 'في أي شهر يجب صيام الفريضة على المسلمين؟')
  await r.click('حفظ')
  await r.page.waitForTimeout(800)
  await r.dump('after edit', 500)
  if (await r.page.getByRole('dialog').isVisible().catch(() => false)) { await r.controls(r.page.getByRole('dialog')) }
})
