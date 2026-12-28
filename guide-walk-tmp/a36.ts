import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('إصدار العلامات')
  await r.dump('release page', 1500)
  await r.controls(r.main())
  await r.shot('a36-release-page')
})
