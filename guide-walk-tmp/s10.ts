import { visit } from './gw'
await visit('student', async (r) => {
  await r.click('امتحاناتي')
  await r.dump('exams after release', 400)
  await r.click('امتحان نصفي - الفقه')
  await r.dump('midterm result', 700)
  await r.shot('s10-midterm-result')
  await r.click('الرئيسية')
  await r.click('علاماتي')
  await r.dump('grades (partial)', 1200)
  await r.shot('s10-grades-partial')
})
