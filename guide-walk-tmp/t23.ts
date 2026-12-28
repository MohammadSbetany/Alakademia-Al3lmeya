import { visit } from './gw'
await visit('teacher', async (r) => {
  await r.goto('/teacher/exams/4106f8e2-e63c-4ef6-9f49-9f1f16a3c582')
  await r.click('إرجاع إلى مسودة'); await r.click('إرجاع إلى مسودة')
  await r.page.waitForTimeout(700)
  await r.dump('draft again', 120)
})
