import { visit } from './gw'
await visit('student', async (r) => {
  await r.click('الاختبارات التدريبية')
  await r.dump('practice page', 500)
  await r.controls(r.main())
  await r.shot('s11-practice')
  await r.click('اختبار جديد', { nth: 1 })
  await r.dump('new practice dialog', 60)
  await r.controls(r.page.getByRole('dialog'))
  await r.shot('s11-practice-dialog', { full: false })
})
