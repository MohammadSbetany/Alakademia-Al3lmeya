import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('إصدار العلامات')
  await r.dump('release page with two', 600)
  await r.check(/^العقيدة/); await r.check(/^السيرة/)
  await r.click('إصدار العلامات')
  await r.dump('dialog', 30)
  await r.click('إصدار العلامات')
  await r.page.waitForTimeout(1500)
  for (let i = 0; i < 3 && (await r.page.getByRole('dialog').isVisible()); i++) {
    console.log('--- warning:\n' + (await r.page.getByRole('dialog').innerText()))
    await r.click('متابعة')
    await r.page.waitForTimeout(2000)
  }
  await r.dump('after year release', 1500)
  await r.controls(r.main())
  await r.shot('a44-year-results')
})
