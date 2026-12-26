import { expect, type Page } from '@playwright/test'
import { messages } from '../../src/lib/i18n/messages/ar'

export { messages }

/** The accounts of scripts/dev-seed.ts */
export const PASSWORD = 'test-pass-1234'

const account = (number: number, fullName: string, home: string) => ({
  fullName,
  home,
  phoneNumber: `059000000${number}`,
  idNumber: `00000000${number}`,
})

export const ADMIN = account(1, 'مدير تجريبي', '/admin/dashboard')
export const TEACHER = account(2, 'معلم تجريبي أول', '/teacher/dashboard')
export const OTHER_TEACHER = account(3, 'معلم تجريبي ثان', '/teacher/dashboard')
export const STUDENT = account(4, 'طالب تجريبي أول', '/student/dashboard')
// Each viewport locks its own student
export const LOCKED_STUDENTS = {
  mobile: account(5, 'طالب تجريبي ثان', '/student/dashboard'),
  desktop: account(6, 'طالب تجريبي ثالث', '/student/dashboard'),
}

export type Account = ReturnType<typeof account>

export async function submitLogin(page: Page, who: Account, password = PASSWORD) {
  await page.getByLabel(messages.fields.phoneNumber).fill(who.phoneNumber)
  await page.getByLabel(messages.fields.idNumber).fill(who.idNumber)
  await page.getByLabel(messages.fields.password).fill(password)
  await page.getByRole('button', { name: messages.login.submit }).click()
}

export async function logIn(page: Page, who: Account) {
  await page.goto('/login')
  await submitLogin(page, who)
  await expect(page).toHaveURL(who.home)
}
