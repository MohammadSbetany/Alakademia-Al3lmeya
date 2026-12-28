import { join } from 'node:path'
import { visit } from './gw'
import './a18'
await visit('admin', async (r) => {
  await r.click('بنك الأسئلة')
  await r.click('الفقه')
  await r.click('استيراد من Word')
  await (await r.field('اختر ملف Word')).setInputFiles(join(import.meta.dirname, 'أسئلة الفقه.docx'))
  await r.click('استيراد من Word')
  await r.page.waitForTimeout(2000)
  await r.dump('review of import', 3500)
  await r.controls(r.main())
  await r.shot('a19-import-review')
  await r.click('استيراد الأسئلة المختارة')
  await r.dump('confirm import', 200)
  await r.shot('a19-import-confirm', { full: false })
  await r.click('استيراد الأسئلة المختارة')
  await r.dump('after import', 1500)
  await r.controls(r.main())
  await r.shot('a19-import-done')
})
