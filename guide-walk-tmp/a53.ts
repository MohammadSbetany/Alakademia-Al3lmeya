import { visit } from './gw'
await visit('admin', async (r) => {
  await r.click('الصفوف'); await r.click('السنة الأولى مسائي')
  const student = r.main().getByRole('listitem').filter({ hasText: 'هدى ناصر' }).last()
  for (const name of ['تسجيل مغادرة', 'إزالة']) {
    await student.getByRole('button', { name: new RegExp(`^${name}`) }).first().click()
    await r.page.waitForTimeout(600)
    console.log(`--- «${name}»:\n` + (await r.page.getByRole('dialog').innerText()))
    await r.controls(r.page.getByRole('dialog'))
    await r.click('رجوع')
  }
  await r.click('أُضيف بالخطأ'); await r.click('أُضيف بالخطأ')
  await r.page.waitForTimeout(1200)
  const text = await r.main().innerText()
  console.log(text.slice(text.indexOf('الطلاب\nإضافة')).replace(/\n+/g, ' | ').slice(0, 500))
  await r.controls(r.main())
  await r.shot('a53-after-mistake')
})
