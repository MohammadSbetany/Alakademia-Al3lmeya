import { visit, type Reader } from './gw'
async function exams(r: Reader, name: string, midterm: string, final: string) {
  await r.click(name)
  for (const [part, grade] of [['امتحان نصفي', midterm], ['امتحان نهائي', final]]) {
    await r.click(`إدخال علامة من الإدارة: ${part}`)
    await r.page.getByRole('dialog').getByRole('textbox').first().fill(grade)
    await r.click('حفظ')
    await r.page.getByRole('dialog').waitFor({ state: 'hidden' })
  }
  await r.click('العودة إلى المقرر')
}
await visit('admin', async (r) => {
  await r.click('الصفوف'); await r.click('السنة الأولى صباحي'); await r.click('المعلمون والطلاب', { nth: 1 })
  await r.click('علامات الأنشطة')
  await r.dump('admin activities page', 500)
  await r.fill('الأنشطة: أنس قاسم', '18'); await r.fill('الأنشطة: مريم عودة', '8')
  await r.click('حفظ العلامات'); await r.see('تم حفظ العلامات')
  await r.click('العودة إلى المقرر')
  await exams(r, 'أنس قاسم', '36', '34')
  await exams(r, 'مريم عودة', '10', '12')
  await r.click('الصفوف'); await r.click('السنة الثانية صباحي'); await r.click('المعلمون والطلاب')
  await r.click('علامات الأنشطة'); await r.fill('الأنشطة: سارة حمدان', '18'); await r.click('حفظ العلامات'); await r.see('تم حفظ العلامات')
  await r.click('العودة إلى المقرر')
  await exams(r, 'سارة حمدان', '35', '30')
  await r.click('الرئيسية')
  console.log((await r.main().innerText()).match(/إصدار العلامات\n+[^\n]+/)?.[0])
})
