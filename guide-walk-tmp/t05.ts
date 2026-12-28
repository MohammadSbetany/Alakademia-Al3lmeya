import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.click('الامتحانات')
  await r.dump('teacher exams', 900)
  await r.click('امتحان نصفي')
  await r.dump('teacher exam page', 2500)
  await r.controls(r.main())
  await r.shot('t05-exam-page')
  // try to publish early, to see the message that the guide quotes
  await r.click('نشر الامتحان')
  await r.dump('publish without questions', 300)
  await r.shot('t05-publish-early', { full: false })
})
