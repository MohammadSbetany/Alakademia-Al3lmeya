import { visit } from './gw'
const ID = '4106f8e2-e63c-4ef6-9f49-9f1f16a3c582'
await visit('admin', async (r) => {
  await r.goto(`/admin/exams/${ID}`)
  const text = await r.main().innerText()
  const at = text.indexOf('أسئلة قبل الامتحان')
  console.log(text.slice(at, at + 500).replace(/\n+/g, ' | '))
  const all = await r.main().locator('a, button, input, select, textarea, summary').evaluateAll((every) => every.map((one) => (one.getAttribute('aria-label') || (one as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim()))
  console.log(all.slice(-14).join(' | '))
  await r.click('أسئلة قبل الامتحان').catch((e) => console.log(String(e).slice(0, 200)))
  await r.dump('pre-exam questions', 700)
  await r.controls(r.main())
  await r.shot('a65-pre-exam')
})
