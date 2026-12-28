import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('المحاضرات')
  await r.dump('lectures default list', 500)
  await r.click('الفقه، الاثنين، 28 كانون الأول 2026، 8:00 م – 9:00 م')
  await r.dump('lecture page (admin)', 900)
  await r.controls(r.main())
  await r.shot('a22-lecture-page')
  await r.click('إلغاء المحاضرة')
  await r.dump('cancel dialog', 60)
  await r.shot('a22-cancel-dialog', { full: false })
  await r.controls(r.page.getByRole('dialog'))
})
