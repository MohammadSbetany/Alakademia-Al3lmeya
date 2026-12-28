import { expect, type Locator } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { currentYear, db, insertListStudents, insertStructureClass, projectNumber } from './db'
import { expectFocusVisible, expectNoSidewaysScroll, pressTab, ready } from './lecture-checks'
import { test } from './test'

const { action, new: created, pages } = messages.academics

test.afterAll(() => db.$disconnect())

/** Nothing of it is under the bar of a phone or outside the window */
const inSight = (menu: Locator) => menu.evaluate((node) => {
  const { top, bottom, left, right } = node.getBoundingClientRect()
  const bar = document.querySelector('[data-bottom-nav]')!.getBoundingClientRect()
  const end = bar.top > innerHeight / 2 ? bar.top : innerHeight
  return top >= 0 && bottom <= end && left >= 0 && right <= innerWidth || `${top} to ${bottom} of ${end}, ${left} to ${right}`
})

test('one menu for each student of a class', async ({ page }, testInfo) => {
  const code = `${projectNumber(testInfo) + 1}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  const year = await currentYear()
  const klass = await insertStructureClass(year.id, `صف القائمة ${code}`, 1, [{ name: `نحو القائمة ${code}` }])
  const names = [1, 2, 3, 4, 5].map((n) => `طالب القائمة ${code}${n}`)
  await insertListStudents(names, klass.id, klass.offerings.map(({ id }) => id))
  await logIn(page, ADMIN)
  await page.goto(`/admin/classes/${klass.id}`)
  const trigger = (name: string) => page.getByRole('button', { name: `${action.menu}: ${name} (${klass.name})`, exact: true })
  const menu = page.getByRole('menu')
  const item = (name: string) => menu.getByRole('menuitem', { name, exact: true })

  await ready(trigger(names[0]))
  // The five buttons are gone from the page
  await expect(page.getByRole('button', { name: new RegExp(`^${action.left}:`) })).toHaveCount(0)

  // It opens in the window for every student, down or up
  for (const name of names) {
    await trigger(name).click()
    await expect(menu).toHaveCount(1)
    await expect(menu).toBeVisible()
    expect(await inSight(menu)).toBe(true)
    await expectNoSidewaysScroll(page)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(trigger(name)).toBeFocused()
  }

  // A long period before the button puts it alone in the next line, at the start of the card
  await trigger(names[0]).locator('xpath=ancestor::li[1]/p').evaluate((period) => period.append(` ${period.textContent}`.repeat(3)))
  await trigger(names[0]).click()
  expect(await inSight(menu)).toBe(true)
  await page.keyboard.press('Escape')
  await trigger(names[4]).focus()

  // With the keyboard only
  await page.keyboard.press('Enter')
  await expect(item(created.transfer)).toBeFocused()
  await expectFocusVisible(page)
  await page.keyboard.press('ArrowUp')
  await expect(item(action.mistake)).toBeFocused()
  await page.keyboard.press('Home')
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowDown')
  await expect(item(action.left)).toBeFocused()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: action.left })).toBeVisible()
  await expect(dialog).toContainText(names[4])
  await page.keyboard.press('Escape')
  await expect(trigger(names[4])).toBeFocused()

  // Tab leaves the menu and goes on after the button
  await trigger(names[0]).focus()
  await page.keyboard.press('ArrowDown')
  await expect(item(created.transfer)).toBeFocused()
  await pressTab(page)
  await expect(menu).toHaveCount(0)
  await expect(page.getByRole('link', { name: `${pages.record}: ${names[1]}` })).toBeFocused()

  // A press beside it, and a link
  await trigger(names[0]).click()
  await page.getByRole('heading', { level: 1 }).click()
  await expect(menu).toHaveCount(0)
  await trigger(names[0]).click()
  await item(created.transfer).click()
  await expect(page).toHaveURL(/\/admin\/students\/[0-9a-f-]{36}\/transfer$/)
})
