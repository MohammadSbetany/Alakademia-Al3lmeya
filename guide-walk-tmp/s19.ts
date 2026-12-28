import { visit } from './gw'
await visit('student5', async (r) => {
  await r.click('علاماتي'); await r.dump('huda grades', 700); await r.shot('s19-grades-nothing-yet')
  await r.goto('/'); await r.click('الاختبارات التدريبية'); await r.dump('practice', 500)
}, { fresh: true })
