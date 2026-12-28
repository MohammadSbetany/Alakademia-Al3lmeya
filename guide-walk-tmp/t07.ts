import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.click('الامتحانات')
  await r.click('امتحان نصفي', { nth: 1 })
  await r.dump('fiqh midterm', 600)
  await r.check('خلط ترتيب الأسئلة')
  await r.click('حفظ')
  await r.dump('saved', 500)
  await r.click('إضافة أسئلة')
  await r.dump('add questions page', 3000)
  await r.controls(r.main())
  await r.shot('t07-add-questions')
})
