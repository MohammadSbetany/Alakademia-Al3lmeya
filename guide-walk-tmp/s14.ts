import { visit } from './gw'
await visit('student', async (r) => {
  await r.click('علاماتي')
  await r.dump('grades after release', 1100)
  await r.shot('s14-grades-released')
})
await visit('student3', async (r) => {
  await r.click('علاماتي')
  await r.dump('khaled grades (failed)', 700)
  await r.click('الرئيسية'); await r.click('صفوفي'); await r.dump('khaled classes', 400)
  await r.click('الرئيسية'); await r.click('موادي الحالية'); await r.dump('khaled subjects', 400)
})
