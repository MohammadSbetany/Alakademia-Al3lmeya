import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('المحاضرات')
  await r.click('الفقه، الاثنين، 28 كانون الأول 2026، 1:30 م – 3:00 م')
  await r.dump('recorded lecture (admin)', 700)
  await r.click('غائب: مريم عودة')
  await r.click('حفظ الحضور')
  await r.dump('after admin save', 300)
  if (await r.page.getByRole('dialog').isVisible()) { await r.shot('a24-attendance-dialog', { full: false }) }
  await r.see('تم حفظ الحضور')
  await r.see('سجل التغييرات')
  await r.click('سجل التغييرات')
  await r.dump('changes log', 1500)
  await r.shot('a24-attendance-log')
})
