import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.click('الامتحانات')
  await r.click('امتحان نصفي', { nth: 1 })
  await r.dump('exam with questions', 2600)
  await r.controls(r.main())
  await r.shot('t10-exam-with-questions')
  await r.click('معاينة')
  await r.dump('preview', 900)
  await r.controls(r.main())
  await r.shot('t10-preview')
})
