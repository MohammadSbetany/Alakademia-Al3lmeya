import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('طلاب بانتظار صف جديد')
  await r.click('السجل الأكاديمي: سارة حمدان')
  console.log('date default:', await r.page.getByLabel('تاريخ التسميع').inputValue())
  await r.check('اجتاز')
  await r.click('تسجيل التسميع')
  await r.page.waitForTimeout(1500)
  await r.dump('after recitation', 800)
  await r.shot('a48-recitation-recorded')
  await r.click('الرئيسية'); await r.click('طلاب بانتظار صف جديد')
  await r.dump('waiting list after recitation', 400)
  // Decisions list
  await r.click('الرئيسية'); await r.click('طلاب بانتظار قرار الإدارة')
  await r.dump('decisions', 900)
  await r.controls(r.main())
  await r.shot('a48-decisions')
})
