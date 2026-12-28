import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.click('بنك الأسئلة'); await r.click('الفقه')
  for (const q of ['في أي شهر يجب الصيام على المسلمين؟', 'كم عدد الصلوات المفروضة في اليوم والليلة؟', 'ما أول أركان الإسلام؟']) {
    await r.click(`فتح السؤال: ${q}`)
    const text = await r.main().innerText()
    console.log(`--- ${q}: ` + text.replace(/\n+/g, ' | ').slice(0, 600))
    await r.controls(r.main())
    await r.shot(`t18-question-${q.slice(0, 8).replace(/\s/g, '-')}`)
    await r.page.goBack(); await r.page.waitForTimeout(500)
  }
})
