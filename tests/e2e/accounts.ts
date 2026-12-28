import { expect, type Page } from '@playwright/test'
import { messages } from '../../src/lib/i18n/messages/ar'

export { messages }

/** exam-taking 7.9, with any date */
export const RESULT_FROM = new RegExp(messages.examTaking.resultFrom.replace(/\{\w+\}/g, '.+').replace(/\.$/, '\\.'))

/** The accounts of scripts/dev-seed.ts */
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

/** Nobody has this ID number */
export const WRONG_ID = '999999999'

export type Account = ReturnType<typeof account>

export async function submitLogin(page: Page, who: Account, idNumber = who.idNumber) {
  await page.getByLabel(messages.fields.phoneNumber).fill(who.phoneNumber)
  await page.getByLabel(messages.fields.idNumber).fill(idNumber)
  await page.getByRole('button', { name: messages.login.submit }).click()
}

export async function logIn(page: Page, who: Account) {
  await page.goto('/login')
  await submitLogin(page, who)
  await expect(page).toHaveURL(who.home)
}
