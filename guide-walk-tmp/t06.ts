import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.click('الامتحانات')
  await r.click('امتحان نصفي')
  await r.click('نشر الامتحان')
  await r.click('نشر الامتحان')
  await r.dump('cannot publish', 700)
  await r.shot('t06-cannot-publish')
})
