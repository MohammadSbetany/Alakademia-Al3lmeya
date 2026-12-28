import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.click('الامتحانات')
  await r.click('امتحان نصفي', { nth: 1 })
  await r.see('جارٍ'); await r.see('مشاركة في واتساب'); await r.see('محاولات الطلاب')
  const text = await r.main().innerText()
  console.log(text.slice(text.indexOf('محاولات الطلاب'), text.indexOf('محاولات الطلاب') + 420).replace(/\n+/g, ' | '))
  await r.shot('t14-exam-running')
  await r.click('أنس قاسم')
  await r.dump('attempt of a student (teacher)', 900)
  await r.shot('t14-attempt')
})
