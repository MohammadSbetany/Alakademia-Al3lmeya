import { visit } from './gw'
import { answerAll } from './exam'
await visit('student5', async (r) => {
  await r.click('امتحاناتي')
  await r.main().getByRole('link').filter({ hasText: 'امتحان نهائي' }).first().click()
  await r.page.waitForLoadState('networkidle'); await r.page.waitForTimeout(500)
  await r.click('بدء الامتحان')
  await r.controls(r.main())
  await r.shot('s16-pre-exam', { full: true })
  await r.click('متابعة إلى الامتحان')
  await r.page.waitForTimeout(800)
  await r.dump('after continue without answer', 500)
  const box = r.page.getByRole('textbox').first()
  await box.fill('نعم، راجعته')
  await r.click('متابعة إلى الامتحان'); await r.page.waitForTimeout(800)
  await r.dump('after answer', 300)
  await r.shot('s16-after-continue', { full: false })
  if (await r.page.getByRole('dialog').isVisible().catch(() => false)) { await r.controls(r.page.getByRole('dialog')); await r.click('بدء الامتحان') }
  await r.page.waitForTimeout(800)
  await answerAll(r)
  await r.click('إرسال الإجابات'); await r.click('إرسال الإجابات')
  await r.page.waitForTimeout(800)
  await r.dump('sent', 300)
})
