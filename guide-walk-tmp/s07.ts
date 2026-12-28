import { visit } from './gw'
await visit('student', async (r) => {
  await r.dump('after a day (student with old login)', 300)
})
await visit('student3', async (r) => {
  await r.dump('khaled dashboard', 300)
  await r.click('امتحاناتي')
  await r.dump('khaled exams', 600)
  await r.click('امتحان نصفي - الفقه')
  await r.dump('missed exam page', 700)
  await r.shot('s07-missed-exam')
  await r.click('طلب امتحان تعويضي')
  await r.dump('request form', 60)
  await r.controls(r.page.getByRole('dialog').or(r.main()).first())
  await r.shot('s07-makeup-form')
}, { fresh: true })
