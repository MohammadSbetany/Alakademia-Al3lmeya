import { expect, test, type Page } from '@playwright/test'
import { ADMIN, logIn, messages, STUDENT, TEACHER } from './accounts'
import { db } from './db'

// The alarms on the real site. Its database role owns the tables, so "configuration" is always active here, and nobody
// made a backup. Each limit is tested in tests/integration/operations/alarms.test.ts

const texts = messages.siteStatus
const MINUTE = 60_000
const PHONE = '0590000001'

const removeRows = async () => {
  await db.loginAttempt.deleteMany({ where: { phoneNumber: PHONE } })
  await db.rateLimitLock.deleteMany({ where: { identifier: `phone:${ADMIN.phoneNumber}` } })
  await db.siteState.deleteMany({ where: { name: 'cleanup' } })
  await db.backupNote.deleteMany()
}
test.beforeAll(removeRows)
test.afterAll(async () => {
  await removeRows()
  await db.$disconnect()
})

const card = (page: Page, name: keyof typeof texts.alarm) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: texts.alarm[name] }) })

async function expectNoScrollingToTheSide(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra).toBeLessThanOrEqual(0)
}

test('admin follows the line on the dashboard to the page, and an alarm ends after a backup', async ({ page }) => {
  await logIn(page, ADMIN)
  const notice = page.getByRole('link', { name: texts.notice })
  await expect(notice).toBeVisible()
  expect((await notice.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expectNoScrollingToTheSide(page)
  await expect(page.getByRole('list').getByRole('link', { name: texts.title })).toHaveAttribute('href', '/admin/site-status')

  await notice.click()
  await expect(page).toHaveURL('/admin/site-status')
  await expect(page.getByRole('heading', { level: 1, name: texts.title })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(6)
  await expect(card(page, 'failedLogins')).toContainText(texts.good)
  await expect(card(page, 'backup')).toContainText(texts.whatToDo.backup)
  await expect(card(page, 'backup')).not.toContainText(texts.good)

  await db.backupNote.create({ data: { name: 'database', bytes: 1, savedAt: new Date() } })
  await page.reload()
  await expect(card(page, 'backup')).toContainText(texts.good)
  await db.backupNote.deleteMany()
})

test('all six alarms fit on the page', async ({ page }, testInfo) => {
  // Old enough that nobody is locked now: a lock lasts 15 minutes
  const before = (minutes: number) => new Date(Date.now() - minutes * MINUTE)
  await db.loginAttempt.createMany({
    data: Array.from({ length: 300 }, () => ({ phoneNumber: PHONE, idNumberHmac: 'x', attemptedAt: before(50), successful: false })),
  })
  await db.rateLimitLock.create({ data: { identifier: `phone:${ADMIN.phoneNumber}`, lockedUntil: before(20) } })
  await db.siteState.create({ data: { name: 'cleanup', value: '', updatedAt: before(200) } })
  await logIn(page, ADMIN)
  // Ten real errors: a page whose table is missing. A broken request of a visitor does not count
  await db.$executeRaw`ALTER TABLE subjects RENAME TO hidden_subjects`
  try {
    for (let i = 0; i < 10; i++) expect((await page.request.get('/admin/subjects')).status()).toBe(500)
  } finally {
    await db.$executeRaw`ALTER TABLE hidden_subjects RENAME TO subjects`
  }
  await page.goto('/admin/site-status')
  for (const name of Object.keys(texts.alarm) as (keyof typeof texts.alarm)[]) {
    await expect(card(page, name)).toContainText(texts.whatToDo[name])
  }
  await expect(page.getByText(texts.good)).toHaveCount(0)
  await expectNoScrollingToTheSide(page)
  await page.screenshot({ path: testInfo.outputPath('six-alarms.png'), fullPage: true })
})

test('others see neither the page nor the line, and only one word at the address', async ({ page, request }) => {
  await page.goto('/admin/site-status')
  await expect(page).toHaveURL('/login')
  for (const user of [TEACHER, STUDENT]) {
    await logIn(page, user)
    await expect(page.getByText(texts.notice)).toHaveCount(0)
    await page.goto('/admin/site-status')
    await expect(page).toHaveURL('/403')
    const both: Record<string, string>[] = [{}, { RSC: '1' }] // The page itself, and a click on a link
    for (const headers of both) {
      const body = await (await page.request.get('/admin/site-status', { headers })).text()
      expect(Object.values(texts.alarm).filter((name) => body.includes(name))).toEqual([])
    }
    await page.context().clearCookies()
  }
  const answer = await request.get('/api/health/alarms')
  expect([answer.status(), await answer.text()]).toEqual([503, 'alarm'])
})
