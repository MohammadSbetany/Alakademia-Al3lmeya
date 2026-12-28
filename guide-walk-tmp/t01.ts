import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.dump('teacher first page, nothing yet')
  await r.controls()
  await r.shot('t01-teacher-first-screen', { full: false })
  await r.shot('t01-teacher-first-page')
  for (const name of ['محاضراتي', 'مقرراتي', 'بنك الأسئلة', 'الامتحانات', 'كتبي']) {
    await r.click('الرئيسية')
    await r.click(name)
    await r.dump(`teacher empty: ${name}`, 500)
  }
}, { fresh: true })
await visit('student', async (r) => {
  await r.dump('student first page, nothing yet')
  await r.controls()
  await r.shot('s01-student-first-screen', { full: false })
  await r.shot('s01-student-first-page')
  for (const name of ['محاضراتي', 'كتبي', 'امتحاناتي', 'علاماتي', 'سجل الحضور', 'الاختبارات التدريبية']) {
    await r.click('الرئيسية')
    await r.click(name)
    await r.dump(`student empty: ${name}`, 500)
  }
}, { fresh: true })
