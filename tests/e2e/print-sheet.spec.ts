import { expect, type Page } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { currentYear, db, daysFromToday, insertListStudents, insertStructureClass, projectNumber } from './db'
import { expectNoSidewaysScroll } from './lecture-checks'
import { test } from './test'

const texts = messages.lectures.sheet

test.afterAll(() => db.$disconnect())

/** The usable width of A4 with the usual margins of 1 cm */
const PAPER = { width: 718, height: 1047 }
const tables = (page: Page) => page.getByRole('main').getByRole('table')

test('the sheets of an offering fit on A4', async ({ page, viewport, browserName }, testInfo) => {
  const code = `${projectNumber(testInfo) + 1}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  const year = await currentYear()
  const klass = await insertStructureClass(year.id, `صف الكشوف ${code}`, 1, [{ name: `نحو الكشوف ${code}` }])
  const [offering] = klass.offerings
  // Enough for a second page of paper, in a mixed order
  const names = Array.from({ length: 40 }, (_, i) => `طالب الكشوف ${code}${String(((i * 7) % 40) + 1).padStart(2, '0')}`)
  await insertListStudents(names, klass.id, [offering.id])
  const day = daysFromToday(1)
  await db.lecture.create({
    data: {
      offeringId: offering.id, day: new Date(`${day}T00:00:00Z`), createdAt: new Date(),
      startTime: new Date('1970-01-01T10:00:00Z'), endTime: new Date('1970-01-01T11:00:00Z'),
    },
  })
  await logIn(page, ADMIN)
  await page.goto(`/admin/offerings/${offering.id}`)
  await expectNoSidewaysScroll(page)
  await page.getByRole('link', { name: texts.title }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts.title)

  await expect(tables(page)).toHaveCount(1)
  await expect(tables(page).getByRole('rowheader')).toHaveText([...names].sort())
  await expect(tables(page).getByRole('columnheader')).toHaveText([texts.number, texts.name, new RegExp(`^${Number(day.slice(-2))}`)])
  await expect(page.getByLabel(texts.month)).toHaveValue(day.slice(0, 7))
  await expectNoSidewaysScroll(page)

  // The button opens the print window of the browser
  await page.evaluate(() => void (window.print = () => void document.body.setAttribute('data-printed', '')))
  await expect(async () => {
    await page.getByRole('button', { name: texts.print }).click()
    await expect(page.locator('body')).toHaveAttribute('data-printed', '', { timeout: 1000 })
  }).toPass()

  await page.getByRole('link', { name: texts.signatures }).click()
  await expect(tables(page).getByRole('columnheader')).toHaveText([texts.number, texts.name, texts.signature])
  await expect(page.getByLabel(texts.month)).toHaveCount(0)
  await expectNoSidewaysScroll(page)

  // On paper: only the sheets, and nothing is cut off
  await page.emulateMedia({ media: 'print' })
  await page.setViewportSize(PAPER)
  for (const kind of ['attendance', 'signatures'] as const) {
    await page.goto(`/admin/offerings/${offering.id}/sheet?kind=${kind}`)
    await expect(page.getByRole('heading', { level: 2 })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(0)
    for (const role of ['button', 'link', 'navigation', 'combobox'] as const) await expect(page.getByRole(role)).toHaveCount(0)
    await expectNoSidewaysScroll(page)
    expect(await tables(page).evaluate((node) => node.scrollWidth <= node.parentElement!.clientWidth)).toBe(true)
  }
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ format: 'A4', margin: { top: '1cm', right: '1cm', bottom: '1cm', left: '1cm' } })
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(2)
  }
  await page.emulateMedia({ media: null })
  await page.setViewportSize(viewport!)
})
