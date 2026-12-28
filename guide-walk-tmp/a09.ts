import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الصفوف')
  await r.click('السنة الأولى صباحي')
  await r.click('المعلمون والطلاب', { nth: 1 })
  await r.dump('aqeedah offering', 500)
  await r.check('يوسف النجار')
  await r.click('إسناد معلم')
  await r.dump('after assign 2', 500)
  // 6. Students
  await r.click('السنة الأولى صباحي')
  await r.click('إضافة طلاب')
  await r.dump('add students')
  await r.controls(r.main())
  await r.shot('a09-add-students')
})
