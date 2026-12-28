import { expect } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { db, newPerson } from './db'
import { watchResponses } from './secrets'
import { test } from './test'

const { accounts: texts, fields, warning } = messages

test.afterAll(() => db.$disconnect())

test('foundation-auth 4.11, 4.12: an admin creates another admin after the dialog, and this admin logs in and can create accounts', async ({ page, browser }) => {
  const second = newPerson(test.info(), 34, 1, 'ADMIN')
  const count = () => db.user.count({ where: { phoneNumber: second.phoneNumber } })
  const responses = watchResponses(page)
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts/create')
  await page.getByLabel(texts.fullName).fill(second.fullName)
  await page.getByLabel(fields.phoneNumber).fill(second.phoneNumber)
  await page.getByLabel(fields.idNumber).fill(second.idNumber)
  await page.getByLabel(texts.role).selectOption({ label: messages.roles.ADMIN })
  const create = page.getByRole('button', { name: texts.create.title, exact: true })
  await create.click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(warning.W59.replace('{name}', second.fullName))
  await expect(dialog.getByRole('button', { name: messages.ui.cancel })).toBeFocused()
  // The whole dialog fits, without scrolling to the side
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('dialog.png') })
  expect(await count()).toBe(0)

  // Going back saves nothing, and keeps what was typed
  await dialog.getByRole('button', { name: messages.ui.cancel }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByLabel(texts.fullName)).toHaveValue(second.fullName)
  await expect(page.getByLabel(texts.role)).toHaveValue('ADMIN')
  expect(await count()).toBe(0)

  await create.click()
  await dialog.getByRole('button', { name: texts.create.admin }).click()
  await expect(page.getByRole('heading', { name: `${texts.create.done} ${second.fullName}` })).toBeVisible()
  expect(await count()).toBe(1)

  const context = await browser.newContext()
  const own = await context.newPage()
  await logIn(own, second)
  await own.goto('/admin/accounts/create')
  await expect(own.getByRole('heading', { level: 1, name: texts.create.title })).toBeVisible()
  await context.close()

  await responses.check([second.idNumber, ADMIN.idNumber])
})
