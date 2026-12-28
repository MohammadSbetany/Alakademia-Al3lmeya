import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الصفوف'); await r.click('السنة الأولى مسائي')
  await r.click('تراجع')
  await r.page.waitForTimeout(800)
  if (await r.page.getByRole('dialog').isVisible()) { console.log('--- undo dialog:\n' + (await r.page.getByRole('dialog').innerText())); await r.controls(r.page.getByRole('dialog')) }
})
