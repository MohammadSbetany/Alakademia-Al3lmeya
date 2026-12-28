import { expect, type Page } from '@playwright/test'
import { formatDay, formatWeekday } from '../../src/lib/i18n'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertCourse, today } from './db'
import { expectFocusVisible, expectNoSidewaysScroll, pressTab, ready, refreshed } from './lecture-checks'
import { test } from './test'

// What admin and students do with lectures (spec 5, task 38). The mobile project is 360 × 640

const t = messages.lectures
const n = t.new

test.afterAll(() => db.$disconnect())

/** The days of `month` (YYYY-MM) on this weekday, 0 is Sunday */
const daysOf = (month: string, weekday: number) =>
  Array.from({ length: 31 }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`).filter((day) => {
    const date = new Date(`${day}T00:00:00Z`)
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day) && date.getUTCDay() === weekday
  })

/** What the database has of the lectures of one offering, in the order of the days */
async function lecturesOf(offeringId: string) {
  const rows = await db.lecture.findMany({ where: { offeringId }, orderBy: [{ day: 'asc' }, { startTime: 'asc' }] })
  return rows.map((row) => ({ day: row.day.toISOString().slice(0, 10), status: row.status }))
}

/** The page of weekly lectures, filled in for the Sundays from 10:00 to 11:00, with the preview shown */
async function preview(page: Page, offeringId: string, from: string, to: string) {
  await page.goto(`/admin/offerings/${offeringId}/lectures/weekly`)
  const show = page.getByRole('button', { name: n.preview })
  await ready(show)
  await page.getByLabel(n.from).fill(from)
  await page.getByLabel(n.to).fill(to)
  await page.getByLabel(n.weekday).selectOption('0')
  await page.getByLabel(n.start).fill('10:00')
  await page.getByLabel(n.end).fill('11:00')
  await show.click()
}

const selected = (page: Page, count: number) =>
  expect(page.getByText(n.selected.replace('{count}', String(count)))).toBeVisible()
const create = (page: Page) => page.getByRole('button', { name: n.create })

test('admin adds the weekly lectures of a month, without a holiday', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 11, 1)
  const month = `${course.startYear}-10`
  const sundays = daysOf(month, 0)
  const holiday = sundays[1]
  // Playwright reads the spaces of the page as normal ones, also those that keep a date on one line
  const holidayName = formatDay(holiday).replace(/\s/g, ' ')
  await logIn(page, ADMIN)
  await page.goto(`/admin/offerings/${course.offering}`)
  await page.getByRole('link', { name: t.action.addWeekly }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.action.addWeekly)

  await preview(page, course.offering, `${month}-01`, `${month}-31`)
  const boxes = page.getByRole('checkbox')
  await expect(boxes).toHaveCount(sundays.length)
  for (const day of sundays) await expect(page.getByText(formatDay(day))).toBeVisible()
  await expect(page.getByRole('checkbox', { name: new RegExp(`${formatWeekday(holiday)}.*${holidayName}`) })).toBeChecked()
  await selected(page, sundays.length)
  await expectNoSidewaysScroll(page)
  expect(await lecturesOf(course.offering), 'the preview saves nothing').toEqual([])

  // A changed form hides the preview, so nobody creates other lectures than the shown ones
  await page.getByLabel(n.end).fill('11:30')
  await expect(boxes).toHaveCount(0)
  await page.getByLabel(n.end).fill('11:00')
  await expect(boxes).toHaveCount(sundays.length)

  await page.getByRole('checkbox', { name: new RegExp(holidayName) }).uncheck()
  await selected(page, sundays.length - 1)
  await create(page).click()
  await expect(page).toHaveURL(/\/admin\/lectures\?/)
  for (const day of sundays) await expect(page.getByText(formatDay(day))).toHaveCount(day === holiday ? 0 : 1)
  expect(await lecturesOf(course.offering)).toEqual(
    sundays.filter((day) => day !== holiday).map((day) => ({ day, status: 'SCHEDULED' }))
  )

  // The same period again: they exist, and the holiday is the only new one
  await preview(page, course.offering, `${month}-01`, `${month}-31`)
  await expect(boxes).toHaveCount(1)
  await expect(page.getByText(t.exists)).toHaveCount(sundays.length - 1)
})

test('the warnings come with their dates, in a dialog that the keyboard can close', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 11, 2)
  // Before the semester and in the past: W19 and W20
  const sundays = daysOf('2025-03', 0)
  await logIn(page, ADMIN)
  await preview(page, course.offering, '2025-03-01', '2025-03-31')
  await expect(page.getByText(n.warningName.W19)).toHaveCount(sundays.length)
  await expect(page.getByText(n.warningName.W20)).toHaveCount(sundays.length)

  await create(page).focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  const back = dialog.getByRole('button', { name: messages.ui.cancel })
  await expect(back).toBeFocused()
  // Both warnings name every date
  for (const day of sundays) await expect(dialog.getByRole('listitem').filter({ hasText: formatDay(day) }).last()).toBeAttached()
  expect(await dialog.getByRole('listitem').filter({ hasText: formatDay(sundays[0]) }).count()).toBeGreaterThanOrEqual(2)
  await expect(back).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByRole('button', { name: messages.warning.continue })).toBeInViewport({ ratio: 1 })
  await expectNoSidewaysScroll(page)

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(create(page)).toBeFocused()
  expect(await lecturesOf(course.offering)).toEqual([])

  await page.keyboard.press('Enter')
  await expect(back).toBeFocused()
  await pressTab(page, true)
  await expect(dialog.getByRole('button', { name: messages.warning.continue })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/admin\/lectures\?/)
  expect(await lecturesOf(course.offering)).toHaveLength(sundays.length)
})

test('a date that cannot be saved is refused by the preview', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 11, 3)
  await logIn(page, ADMIN)
  await preview(page, course.offering, '1999-12-01', '1999-12-31')
  await expect(page.getByText(messages.ui.dateInvalid)).toBeVisible()
  await expect(create(page)).toHaveCount(0)
})

test('admin selects lectures, cancels them and restores one', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 11, 4)
  const days = daysOf(`${course.startYear}-11`, 1).concat(daysOf(`${course.startYear}-12`, 1))
  const ids: string[] = []
  for (const day of days) ids.push(await course.lecture(day, '10:00', '11:00'))
  await logIn(page, ADMIN)
  const list = `/admin/lectures?${new URLSearchParams({ from: days[0], to: days.at(-1)!, subject: course.subject })}`
  await page.goto(list)

  const box = (index: number) => page.getByRole('checkbox').nth(index)
  await ready(box(0))
  await expect(page.getByRole('checkbox')).toHaveCount(days.length)
  await box(0).check()
  await box(1).check()
  await selected(page, 2)

  // The bar of the selection hides no box from the keyboard
  await box(0).focus()
  for (let i = 1; i < days.length; i++) {
    do await pressTab(page)
    while (!(await box(i).evaluate((node) => node === document.activeElement)))
    await expectFocusVisible(page)
  }
  await expectNoSidewaysScroll(page)

  const open = page.getByRole('button', { name: t.action.cancel, exact: true })
  await open.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: messages.ui.cancel })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()
  await selected(page, 2)
  expect((await lecturesOf(course.offering)).map((row) => row.status)).not.toContain('CANCELLED')

  await open.click()
  await dialog.getByRole('button', { name: t.action.cancel }).click()
  await expect(dialog).toBeHidden()
  const card = (day: string) => page.getByRole('listitem').filter({ hasText: formatDay(day) })
  await expect(card(days[0])).toContainText(t.state.CANCELLED)
  await expect(card(days[1])).toContainText(t.state.CANCELLED)
  await expect(card(days[2])).not.toContainText(t.state.CANCELLED)
  // The choice is empty again
  await expect(open).toHaveCount(0)
  expect((await lecturesOf(course.offering)).map((row) => row.status)).toEqual(
    days.map((_, i) => (i < 2 ? 'CANCELLED' : 'SCHEDULED'))
  )

  await page.goto(`/admin/lectures/${ids[0]}`)
  const undo = page.getByRole('button', { name: messages.academics.action.undo })
  await ready(undo)
  await undo.click()
  await dialog.getByRole('button', { name: t.new.confirm.restore.title }).click()
  await expect(undo).toHaveCount(0)
  await expect(page.getByRole('button', { name: t.action.cancel })).toBeVisible()
  expect((await lecturesOf(course.offering)).map((row) => row.status).slice(0, 2)).toEqual(['SCHEDULED', 'CANCELLED'])
})

test('the student sees the lecture, the status and a cancelled one', async ({ page, browser }, testInfo) => {
  const course = await insertCourse(testInfo, 11, 5)
  const [past, later] = ['2026-10-05', `${course.startYear}-11-02`]
  const now = await course.lecture()
  const before = await course.lecture(past, '10:00', '11:00')
  const cancelled = await course.lecture(later, '10:00', '11:00')
  await logIn(page, ADMIN)

  await page.goto(`/admin/lectures/${cancelled}`)
  const cancel = page.getByRole('button', { name: t.action.cancel })
  await ready(cancel)
  await cancel.click()
  await page.getByRole('dialog').getByRole('button', { name: t.action.cancel }).click()
  await expect(page.getByRole('button', { name: messages.academics.action.undo })).toBeVisible()

  const record = async (lectureId: string, status: 'PRESENT' | 'ABSENT') => {
    await page.goto(`/admin/lectures/${lectureId}`)
    const save = page.getByRole('button', { name: t.action.save })
    await ready(save)
    for (const name of course.names.slice(0, 2)) {
      await page.getByRole('button', { name: `${t.status[status]}: ${name}`, exact: true }).click()
    }
    const history = refreshed(page)
    await save.click()
    await expect(page.getByText(t.saved, { exact: true })).toBeVisible()
    await history
  }
  await record(now, 'PRESENT')
  await record(before, 'ABSENT')

  const context = await browser.newContext()
  const student = await context.newPage()
  await logIn(student, course.student)
  const card = (day: string) => student.getByRole('listitem').filter({ hasText: formatDay(day) })
  await student.goto('/student/lectures')
  await expect(card(today())).toContainText(t.page.today)
  await expect(card(today())).toContainText(t.status.PRESENT)
  await expect(card(later)).toContainText(t.state.CANCELLED)
  await expect(card(past)).toHaveCount(0)
  await expectNoSidewaysScroll(student)

  await student.goto('/student/attendance')
  await expect(card(past)).toContainText(t.status.ABSENT)
  await expect(student.getByText('حاضر: 0، متأخر: 0، غائب: 1')).toBeVisible()
  // Nothing about the others, and nobody who recorded it (10.8, 10.9)
  for (const hidden of [course.names[1], course.names[2], ADMIN.fullName]) {
    await expect(student.getByText(hidden)).toHaveCount(0)
  }
  await expectNoSidewaysScroll(student)

  // A correction shows from the next request
  await record(before, 'PRESENT')
  await student.reload()
  await expect(card(past)).toContainText(t.status.PRESENT)
  await expect(student.getByText('حاضر: 1، متأخر: 0، غائب: 0')).toBeVisible()
  await context.close()
})
