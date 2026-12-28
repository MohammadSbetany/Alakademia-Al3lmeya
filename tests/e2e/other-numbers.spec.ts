import { expect } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { db, newPerson } from './db'
import { test } from './test'

const { fields, login, accounts: texts, warning } = messages

test.afterAll(() => db.$disconnect())

test('foundation-auth 23.10: the button for letters is only on a phone', async ({ browser }) => {
  for (const hasTouch of [true, false]) {
    const context = await browser.newContext({ hasTouch, isMobile: hasTouch, viewport: { width: 360, height: 640 } })
    const page = await context.newPage()
    await page.goto('/login')
    const idNumber = page.getByLabel(fields.idNumber)
    const letters = page.getByRole('button', { name: fields.withLetters })
    await expect(idNumber).toHaveAttribute('inputmode', 'numeric')
    if (hasTouch) {
      await letters.tap()
      await expect(idNumber).toHaveAttribute('inputmode', 'text')
      await expect(idNumber).toBeFocused()
      await page.getByRole('button', { name: fields.onlyDigits }).tap()
      await expect(idNumber).toHaveAttribute('inputmode', 'numeric')
    } else {
      await expect(letters).toBeHidden()
    }
    await context.close()
  }
})

test('foundation-auth 23.1, 23.5: a person with a foreign phone number and a passport gets an account and logs in', async ({ page, browser }) => {
  const usual = newPerson(test.info(), 31, 1)
  const code = usual.idNumber.slice(3)
  const who = { ...usual, phoneNumber: `+9627${code}00`, idNumber: `KB${code}` }

  await logIn(page, ADMIN)
  await page.goto('/admin/accounts/create')
  await page.getByLabel(texts.fullName).fill(who.fullName)
  await page.getByLabel(fields.phoneNumber).fill(`+962 7${code} 00`)
  await page.getByLabel(fields.idNumber).fill(`kb-${code}`)
  await page.getByLabel(texts.role).selectOption('STUDENT')
  await page.getByRole('button', { name: texts.create.title, exact: true }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(warning.W57)
  await expect(dialog).toContainText(warning.W58)
  await expect(dialog).toContainText(who.phoneNumber)
  await expect(dialog).not.toContainText(/kb/i)
  await dialog.getByRole('button', { name: warning.continue }).click()
  await expect(page.getByText(`${texts.create.done} ${who.fullName}`)).toBeVisible()

  // Typed as it is printed in the passport, with small letters or spaces
  const context = await browser.newContext()
  const own = await context.newPage()
  await own.goto('/login')
  await own.getByLabel(fields.phoneNumber).fill(`+962 7${code} 00`)
  await own.getByLabel(fields.idNumber).fill(`kb ${code}`)
  await own.getByRole('button', { name: login.submit }).click()
  await expect(own).toHaveURL('/student/dashboard')
  await context.close()
})
