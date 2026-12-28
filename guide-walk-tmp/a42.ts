import { visit, type Reader } from './gw'
async function newClass(r: Reader, name: string, studyYear: string, subject: string) {
  await r.click('الصفوف'); await r.click('إنشاء صف')
  await r.fill('اسم الصف', name); await r.select('العام الأكاديمي', '2027-2028'); await r.select('السنة الدراسية', studyYear)
  await r.click('إضافة مادة إلى الفصل الأول'); await r.select('المادة', subject)
  await r.click('إنشاء صف')
}
await visit('admin', async (r) => {
  await r.click('الأعوام الأكاديمية')
  await r.dump('years list', 400)
  console.log('defaults:', await r.page.locator('input[type=date]').evaluateAll((all) => all.map((one) => (one as HTMLInputElement).value)))
  const group = (name: string) => r.page.getByRole('group', { name, exact: true })
  await r.fill('تاريخ النهاية', '2028-01-15', { scope: group('الفصل الأول') })
  await r.fill('تاريخ البداية', '2028-02-01', { scope: group('الفصل الثاني') })
  await r.click('إنشاء العام الأكاديمي')
  await r.dump('new year page', 300)
  await newClass(r, 'السنة الثانية صباحي', 'السنة الثانية', 'السيرة')
  await newClass(r, 'السنة الثالثة صباحي', 'السنة الثالثة', 'الفقه')
  await r.click('الصفوف')
  await r.dump('classes list after new year', 500)
})
