import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { testPdf } from '../scripts/test-pdf'
import { visit } from './gw'
const pdf = join(import.meta.dirname, 'كتاب الفقه.pdf')
writeFileSync(pdf, testPdf({ pages: 3 }))
await visit('admin', async (r) => {
  await r.click('الكتب')
  await r.click('الفقه')
  await (await r.field('رفع الكتاب')).setInputFiles(pdf)
  await r.page.waitForTimeout(6000)
  await r.dump('after upload', 1200)
  await r.controls(r.main())
  await r.shot('a13-book-uploaded')
  await r.click('نشر الكتاب')
  await r.dump('publish dialog', 300)
  await r.shot('a13-book-publish-dialog', { full: false })
  await r.click('نشر الكتاب')
  await r.dump('after publish', 1200)
  await r.controls(r.main())
  await r.shot('a13-book-published')
})
