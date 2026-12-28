import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.click('بنك الأسئلة'); await r.click('الفقه')
  await r.click('فتح السؤال: كم عدد فروض الوضوء عند الشافعية؟')
  await r.click('إظهار السؤال')
  if (await r.page.getByRole('dialog').isVisible().catch(() => false)) { await r.dump('show dlg', 30); await r.click('إظهار السؤال') }
  await r.goto('/')
  await r.click('الامتحانات')
  // the draft final of Fiqh: third «امتحان نهائي»? find by text
  const card = r.main().getByRole('link').filter({ hasText: 'امتحان نهائي' }).filter({ hasText: 'الفقه' })
  console.log('fiqh final links: ' + (await card.count()))
  await card.first().click(); await r.page.waitForLoadState('networkidle'); await r.page.waitForTimeout(500)
  await r.dump('draft final', 900)
  await r.controls(r.main())
  await r.click('إضافة أسئلة')
  await r.dump('add questions', 600)
  await r.controls(r.main())
})
