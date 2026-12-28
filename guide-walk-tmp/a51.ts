import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('طلاب بانتظار صف جديد')
  await r.click('تسكين في صف')
  console.log('chosen:', await r.page.getByLabel('الصف الجديد').evaluate((one) => (one as HTMLSelectElement).selectedOptions[0]?.text))
  await r.select('الصف الجديد', /السنة الثانية صباحي، السنة الثانية، .*2027-2028/)
  await r.click('عرض ما سيتغير')
  await r.dump('plan', 900)
  await r.shot('a51-plan')
  await r.click('تسكين في صف')
  await r.page.waitForTimeout(1500)
  if (await r.page.getByRole('dialog').isVisible()) { console.log('--- warning:\n' + (await r.page.getByRole('dialog').innerText())); await r.click('متابعة'); await r.page.waitForTimeout(1500) }
  await r.dump('placed', 500)
  await r.controls(r.main())
})
