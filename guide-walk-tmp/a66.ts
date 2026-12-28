import { visit } from './gw'
const ID = '4106f8e2-e63c-4ef6-9f49-9f1f16a3c582'
await visit('admin', async (r) => {
  await r.goto(`/admin/exams/${ID}`)
  await r.click('إضافة سؤال قبل الامتحان')
  const text = await r.main().innerText()
  const at = text.indexOf('أسئلة قبل الامتحان')
  console.log(text.slice(at, at + 600).replace(/\n+/g, ' | '))
  const all = await r.main().locator('a, button, input, select, textarea, summary').evaluateAll((every) => every.map((one) => `${one.tagName.toLowerCase()}${(one as HTMLInputElement).type ? ':' + (one as HTMLInputElement).type : ''}[${(one.getAttribute('aria-label') || [...((one as HTMLInputElement).labels ?? [])].map((l) => l.innerText).join(' ') || (one as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim()}]`))
  console.log(all.slice(all.findIndex((x) => x.includes('تصفية')) + 1).join(' | '))
  await r.main().evaluate((el) => el.scrollIntoView(false))
  await r.shot('a66-pre-exam-form')
})
