import { expect } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertAccount, newPerson } from './db'
import { expectNoSidewaysScroll } from './lecture-checks'
import { test } from './test'

const texts = messages.accounts

test.afterAll(() => db.$disconnect())

test('the accounts are a table on a computer and cards on a phone', async ({ page, viewport }) => {
  const person = newPerson(test.info(), 40, 1) // Group 40
  await insertAccount(person)
  // The longest that a cell can hold: a foreign number of 15 digits, and a passport that ends with letters
  const code = person.idNumber.slice(3)
  const foreign = { ...newPerson(test.info(), 40, 2), phoneNumber: `+9627${code}00000`, idNumber: `${code}KBWM` }
  await insertAccount(foreign)
  await logIn(page, ADMIN)
  // Students only, the newest first: many teachers of other tests could fill the first page
  await page.goto('/admin/accounts?role=STUDENT')
  const table = page.getByRole('main').getByRole('table')
  const cards = page.getByRole('main').getByRole('listitem').filter({ has: page.getByRole('heading') })

  /** Only one of the two is there for a screen reader and the keyboard */
  const expectOnce = async () => {
    const shown = page.getByRole('main').locator('li, tr').filter({ hasText: foreign.phoneNumber }).filter({ visible: true })
    await expect(shown).toHaveCount(1)
    await expect(shown).toContainText('****KBWM')
    await expect(page.getByRole('button', { name: `${texts.deactivate.open}: ${foreign.fullName}` })).toHaveCount(1)
    await expect(page.getByRole('link', { name: `${messages.academics.pages.record}: ${foreign.fullName}` })).toHaveCount(1)
  }

  if (viewport!.width < 1024) {
    await expect(table).toHaveCount(0)
    await expect(cards.first()).toBeVisible()
    await expectOnce()
    await expectNoSidewaysScroll(page)
    return
  }

  await expect(cards).toHaveCount(0)
  await expect(table).toHaveAccessibleName(texts.title)
  await expect(table.getByRole('columnheader')).toHaveText([
    texts.fullName, texts.role, messages.fields.phoneNumber, messages.fields.idNumber, texts.status, texts.list.actions,
  ])
  await expectOnce()
  // Everything is in the window, at the smallest width of the table too
  for (const width of [1280, 1024]) {
    await page.setViewportSize({ width, height: 720 })
    expect(await table.evaluate((node) => node.scrollWidth <= node.parentElement!.clientWidth)).toBe(true)
    await expectNoSidewaysScroll(page)
  }

  // The dialog stays open when the window becomes narrow, for example a tablet that is turned
  const name = `${texts.deactivate.open}: ${person.fullName}`
  const dialog = page.getByRole('dialog')
  await expect(async () => {
    await page.getByRole('button', { name }).click()
    await expect(dialog).toBeVisible({ timeout: 1000 })
  }).toPass()
  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(table).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: texts.deactivate.open }).click()
  await expect(page.getByText(`${texts.deactivate.done} ${person.fullName}`)).toBeFocused()
  await expect(page.getByRole('button', { name: `${texts.reactivate.open}: ${person.fullName}` })).toBeVisible()
})
