import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الصفوف')
  await r.click('السنة الأولى صباحي')
  await r.click('المعلمون والطلاب')
  const text = await r.main().innerText()
  console.log(text.slice(text.indexOf('الطلاب والعلامات'), text.indexOf('الطلاب والعلامات') + 700).replace(/\n+/g, ' | '))
  await r.click('أنس قاسم')
  await r.dump('student grade page (admin)', 1200)
  await r.controls(r.main())
  await r.shot('a34-student-grades')
})
