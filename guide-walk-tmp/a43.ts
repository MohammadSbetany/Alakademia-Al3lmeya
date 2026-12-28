import { visit } from './gw'
await visit('admin', async (r) => {
  for (const [old, next] of [['السنة الأولى صباحي', 'السنة الثانية صباحي'], ['السنة الثانية صباحي', 'السنة الثالثة صباحي']]) {
    await r.click('الصفوف'); await r.click(old)
    const options = await r.page.getByLabel('الصف التالي').locator('option').allInnerTexts()
    console.log('options:', options)
    await r.select('الصف التالي', next)
    const form = r.page.locator('form').filter({ has: r.page.getByLabel('الصف التالي') })
    await form.getByRole('button', { name: 'حفظ', exact: true }).click()
    await r.page.waitForTimeout(1200)
    console.log((await form.innerText()).replace(/\n+/g, ' | '))
  }
  await r.shot('a43-next-class')
})
