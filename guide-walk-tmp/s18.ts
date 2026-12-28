import { visit } from './gw'
await visit('student', async (r) => {
  await r.dump('anas home', 400)
  await r.click('صفوفي'); await r.dump('my classes', 900); await r.shot('s18-classes')
  await r.goto('/'); await r.click('موادي الحالية'); await r.dump('current subjects', 600); await r.shot('s18-current-subjects')
  await r.goto('/'); await r.click('علاماتي'); await r.dump('grades', 1200); await r.shot('s18-grades')
  await r.goto('/'); await r.click('محاضراتي'); await r.dump('lectures', 400)
  await r.goto('/'); await r.click('كتبي'); await r.dump('books', 400)
  await r.goto('/'); await r.click('الاختبارات التدريبية'); await r.dump('practice', 700); await r.controls(r.main())
})
