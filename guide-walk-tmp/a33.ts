import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('النتائج الجاهزة')
  await r.click('عرض الرسالة')
  await r.dump('message shown', 700)
  await r.shot('a33-full-marks-message')
  const wa = r.page.getByRole('link', { name: /مشاركة في واتساب/ }).first()
  console.log('wa:', decodeURIComponent((await wa.getAttribute('href')) ?? ''))
  await r.click('عرض ملف الإجابات')
  await r.page.waitForTimeout(3000)
  await r.dump('answers file page', 600)
  await r.controls(r.main())
  await r.shot('a33-answers-file')
})
