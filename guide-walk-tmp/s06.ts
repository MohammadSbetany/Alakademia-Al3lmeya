import { visit } from './gw'
await visit('student', async (r) => {
  await r.click('امتحاناتي')
  await r.dump('my exams after demo end', 700)
  await r.click('امتحان تجريبي في الطهارة - الفقه')
  await r.dump('demo result', 900)
  await r.controls(r.main())
  await r.shot('s06-demo-result')
})
