import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الأعوام الأكاديمية')
  const values = await r.page.locator('input[type=date]').evaluateAll((all) => all.map((one) => (one as HTMLInputElement).value))
  console.log('defaults:', values)
  // A reader who forgets the two empty fields
  await r.click('إنشاء العام الأكاديمي')
  await r.dump('after create with empty fields', 900)
  const group = (name: string) => r.page.getByRole('group', { name, exact: true })
  await r.fill('تاريخ النهاية', '2027-01-15', { scope: group('الفصل الأول') })
  await r.fill('تاريخ البداية', '2027-02-01', { scope: group('الفصل الثاني') })
  await r.click('إنشاء العام الأكاديمي')
  await r.dump('year page')
  await r.controls(r.main())
  await r.shot('a03-year-page')
})
