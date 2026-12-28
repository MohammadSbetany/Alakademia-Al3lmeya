import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.dump('teacher home', 600)
  await r.click('الامتحانات')
  await r.dump('teacher exams', 1500)
  await r.goto('/')
  await r.click('بنك الأسئلة')
  await r.dump('bank subjects', 400)
  await r.click('الفقه')
  await r.dump('bank fiqh', 1400)
  await r.controls(r.main())
})
