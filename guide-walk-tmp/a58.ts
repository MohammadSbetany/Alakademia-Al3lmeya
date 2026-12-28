import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الحسابات')
  await r.click('السجل الأكاديمي: خالد سلامة')
  const text = await r.main().innerText()
  console.log(text.slice(0, 700).replace(/\n+/g, ' | '))
  await r.click('تغيير النتيجة')
  await r.dump('change result', 1200)
  await r.controls(r.main())
  await r.shot('a58-change-result', { full: true })
})
// subject: replace / remove on Huda
await visit('admin', async (r) => {
  await r.click('الحسابات')
  await r.click('السجل الأكاديمي: هدى ناصر')
  await r.click('استبدال المادة: العقيدة')
  await r.dump('replace subject', 1200)
  await r.controls(r.main())
  await r.shot('a58-replace-subject', { full: true })
  await r.page.goBack()
  await r.click('إزالة: العقيدة')
  await r.dump('remove subject', 300)
  await r.shot('a58-remove-subject-dlg', { full: false })
})
