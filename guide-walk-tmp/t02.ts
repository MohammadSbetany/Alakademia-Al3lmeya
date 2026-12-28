import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.dump('teacher dashboard with offerings')
  await r.click('محاضراتي')
  await r.dump('my lectures')
  await r.controls(r.main())
  await r.shot('t02-my-lectures')
  await r.see('اليوم')
  await r.click('تسجيل الحضور')
  await r.dump('attendance page')
  await r.controls(r.main())
  await r.shot('t02-attendance')
})
