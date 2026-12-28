import { randomInt, randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { ADMIN, logIn, messages, STUDENT, TEACHER } from './accounts'
import { db } from './db'

// The list of the times that admin continued after a warning. An audit entry can never be deleted, so these stay,
// on a day of long ago that no other run has. What the list may show is tested in tests/integration/academics

const t = messages.continuedWarnings
const DAY = new Date(Date.UTC(1910, 0, randomInt(30_000))).toISOString().slice(0, 10)
const LONG = 'التفسير الميسر وأصول الحديث الشريف ومصطلحه للمستوى المتقدم'

test('admin finds the list on the main page, filters it, and nothing is wider than the screen', async ({ page }, testInfo) => {
  const { id: userId } = await db.user.findFirstOrThrow({ where: { phoneNumber: ADMIN.phoneNumber } })
  const examId = randomUUID()
  const slots = [{ day: '2030-10-05', start: '10:00', end: '11:30' }, { day: '2030-10-12', start: '10:00', end: '11:30' }]
  await db.auditLog.createMany({
    data: [
      { action: 'exam_corrected', details: { examId, reason: 'سبب سري', warnings: [{ code: 'W28', params: {} }, { code: 'W35', params: {} }] } },
      { action: 'enrollment_created', details: { studentId: randomUUID(), warnings: [{ code: 'W1', params: { count: 4, semester: 'FIRST', subjects: [LONG, 'الفقه', 'النحو', 'السيرة'] } }] } },
      { action: 'teacher_assigned', details: { offeringId: randomUUID(), warnings: [{ code: 'W22', params: { teacher: 'عبد الرحمن عبد اللطيف أبو سنينة', subject: LONG, slots } }] } },
    ].map((data, i) => ({ ...data, userId, createdAt: new Date(`${DAY}T0${i + 6}:00:00Z`) })),
  })

  await logIn(page, ADMIN)
  await page.getByRole('listitem').getByRole('link', { name: t.title }).click()
  await expect(page.getByRole('heading', { level: 1, name: t.title })).toBeVisible()
  await page.getByLabel(messages.lectures.new.from).fill(DAY)
  await page.getByLabel(messages.lectures.new.to).fill(DAY)
  await page.getByRole('button', { name: messages.accounts.list.submit }).click()
  await expect(page).toHaveURL(new RegExp(`from=${DAY}`))
  const rows = page.getByRole('main').getByRole('heading', { level: 2 })
  await expect(rows.first()).toHaveText(t.action.teacher_assigned)
  await expect(rows.last()).toHaveText(t.action.exam_corrected)
  await expect(page.getByRole('main')).not.toContainText('سري')
  await expect(page.getByRole('link', { name: t.open.exam })).toHaveAttribute('href', `/admin/exams/${examId}`)
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra).toBeLessThanOrEqual(0)
  await page.screenshot({ path: testInfo.outputPath('list.png'), fullPage: true })

  await page.getByLabel(t.kind).selectOption({ label: t.code.W28 })
  await page.getByRole('button', { name: messages.accounts.list.submit }).click()
  await expect(page).toHaveURL(/code=W28/)
  await expect(page.getByLabel(t.kind)).toHaveValue('W28')
  await expect(page.getByLabel(messages.lectures.new.from)).toHaveValue(DAY)
  await expect(page.getByText(messages.warning.W35)).toBeVisible()
  expect(new Set(await rows.allTextContents())).toEqual(new Set([t.action.exam_corrected]))
})

for (const account of [TEACHER, STUDENT]) {
  test(`${account === TEACHER ? 'a teacher' : 'a student'} cannot open the list`, async ({ page }) => {
    await logIn(page, account)
    await page.goto('/admin/continued-warnings')
    await expect(page).toHaveURL('/403')
  })
}
