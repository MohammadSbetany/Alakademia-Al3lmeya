import { expect, type Page } from '@playwright/test'
import { fillText } from '../../src/lib/i18n/warnings'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertAccount, newPerson } from './db'
import { expectNoSidewaysScroll } from './lecture-checks'
import { watchResponses } from './secrets'
import { test } from './test'

const texts = messages.accounts.many
const person = (number: number) => newPerson(test.info(), 32, number)
const row = ({ fullName, phoneNumber, idNumber }: ReturnType<typeof person>) => [fullName, phoneNumber, idNumber].join('\t')
const area = (page: Page) => page.getByLabel(texts.lines)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const submit = (count: number) => fillText(texts.submit, { count })
const card = (page: Page, line: number) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 4, name: new RegExp(`^${fillText(texts.line, { line })}(?!\\d)`) }) })

test.afterAll(() => db.$disconnect())

test('admin pastes lines, corrects the wrong ones and creates all accounts', async ({ page, browser }) => {
  const [first, second, short, taken] = [1, 2, 3, 4].map(person)
  await insertAccount(taken)
  const responses = watchResponses(page)
  const asked: string[] = []
  page.on('request', (request) => asked.push(request.url()))

  await logIn(page, ADMIN)
  await page.goto('/admin/accounts')
  await page.getByRole('link', { name: texts.title }).click()
  await expect(page.getByRole('heading', { level: 1, name: texts.title })).toBeVisible()

  // As a spreadsheet copies it on Windows
  const wrong = { ...short, idNumber: short.idNumber.slice(4) }
  await area(page).fill(['الاسم\tرقم الهاتف\tرقم الهوية', row(first), row(wrong), row(taken), row(second), ''].join('\r\n'))
  await page.getByLabel(messages.accounts.role).selectOption('STUDENT')
  asked.length = 0
  await button(page, texts.check).click()

  const result = page.locator('[tabindex="-1"]').filter({ has: page.getByRole('heading', { name: texts.preview }) })
  await expect(result).toBeFocused()
  await expect(result).toContainText(fillText(texts.right, { count: 3 }))
  await expect(result).toContainText(fillText(texts.wrong, { count: 1 }))
  await expect(card(page, 3)).toContainText(messages.account.idNumberInvalid)
  await expect(card(page, 2)).toContainText(first.idNumber)
  await expectNoSidewaysScroll(page)
  // The preview is made in the browser
  expect(asked).toEqual([])

  await button(page, submit(3)).click()
  await expect(page.getByRole('heading', { name: fillText(texts.done, { count: 2 }) })).toBeVisible()
  await expect(area(page)).toHaveValue(`${row(wrong)}\n${row(taken)}`)
  await expect(card(page, 1)).toContainText(messages.account.idNumberInvalid)
  await expect(card(page, 2)).toContainText(messages.account.idNumberTaken)
  await expectNoSidewaysScroll(page)
  expect(await page.content()).not.toContain(first.idNumber)

  // The button marks the line, and what is typed takes its place
  await button(page, fillText(texts.fix, { line: 1 })).click()
  await expect(area(page)).toBeFocused()
  await page.keyboard.insertText(row(short))
  await expect(area(page)).toHaveValue(`${row(short)}\n${row(taken)}`)
  await expect(page.getByText(texts.changed)).toBeVisible()
  await button(page, fillText(texts.fix, { line: 2 })).click()
  await page.keyboard.press('Backspace')
  await button(page, texts.check).click()
  await button(page, submit(1)).click()

  await expect(page.getByRole('heading', { name: fillText(texts.done, { count: 1 }) })).toBeVisible()
  await expect(page.getByText(texts.canLogIn)).toBeVisible()
  const content = await page.content()
  for (const who of [first, second, short, taken]) {
    expect(content).not.toContain(who.idNumber)
    expect(asked.join(' ')).not.toContain(who.idNumber)
  }
  await responses.check([first, second, short, taken].map(({ idNumber }) => idNumber))

  const context = await browser.newContext()
  await logIn(await context.newPage(), short)
  await context.close()
})

test('an answer that is lost: the accounts exist, the second try creates none twice, and the page says so', async ({ page }) => {
  const people = [10, 11].map(person)
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts/create-many')
  await area(page).fill(people.map(row).join('\n'))
  await page.getByLabel(messages.accounts.role).selectOption('STUDENT')
  await button(page, texts.check).click()

  let sent = 0
  await page.route('**/admin/accounts/create-many', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    // The site does the work, and the answer is lost on the way back
    if (++sent === 1) await route.fetch()
    return sent === 1 ? route.abort('connectionreset') : route.fallback()
  })
  await button(page, submit(2)).click()
  await expect(page.getByText(texts.noAnswer)).toBeVisible()
  await expect(area(page)).toHaveValue(people.map(row).join('\n'))
  const phones = { in: people.map(({ phoneNumber }) => phoneNumber) }
  const made = await db.user.findMany({ where: { phoneNumber: phones }, select: { id: true } })
  expect(made).toHaveLength(2)

  await button(page, submit(2)).click()
  await expect(page.getByText(texts.none)).toBeVisible()
  await expect(page.getByText(texts.restAfterLost)).toBeVisible()
  await expect(card(page, 1)).toContainText(messages.account.idNumberTaken)
  expect(sent).toBe(2)
  expect(await db.user.count({ where: { phoneNumber: phones } })).toBe(2)
  for (const { id } of made) {
    expect(await db.auditLog.count({ where: { action: 'account_created', details: { path: ['accountId'], equals: id } } })).toBe(1)
  }
})

test('a passport, a phone of another country and a zero that the spreadsheet dropped: marked, and created after one confirmation', async ({ page, browser }) => {
  const [usual, foreign, cut, noPhone] = [20, 21, 22, 23].map(person)
  Object.assign(foreign, { phoneNumber: `+96279${foreign.phoneNumber.slice(3)}`, idNumber: `KB${foreign.idNumber.slice(2)}` })
  const whole = `0${cut.idNumber.slice(1)}`
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts/create-many')
  await area(page).fill([
    row(usual), row(foreign), row({ ...cut, idNumber: whole.slice(1) }), row({ ...noPhone, phoneNumber: noPhone.phoneNumber.slice(1) }),
  ].join('\n'))
  await page.getByLabel(messages.accounts.role).selectOption('STUDENT')
  await button(page, texts.check).click()

  await expect(page.getByText(fillText(texts.zeroLines, { lines: '3، 4' }))).toBeVisible()
  await expect(card(page, 3)).toContainText(texts.zeroLost.idNumber)
  await expect(card(page, 3).getByText(whole.slice(1), { exact: true })).toBeVisible()
  await expect(card(page, 4)).toContainText(texts.zeroLost.phoneNumber)
  await expect(card(page, 4)).toContainText(messages.account.phoneInvalid)
  await expect(card(page, 2)).toContainText(foreign.phoneNumber)
  await expectNoSidewaysScroll(page)

  await button(page, submit(3)).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(messages.warning.W57)
  await expect(dialog).toContainText(fillText(texts.otherIdLines, { lines: '2، 3' }))
  await expect(dialog).toContainText(fillText(texts.zeroLines, { lines: '3' }))
  await expectNoSidewaysScroll(page)
  const phones = { in: [usual, foreign, cut].map(({ phoneNumber }) => phoneNumber) }
  expect(await db.user.count({ where: { phoneNumber: phones } })).toBe(0)

  // Back: admin looks at the original, and puts the zero there
  await button(page, messages.ui.cancel).click()
  await button(page, fillText(texts.fix, { line: 3 })).click()
  await page.keyboard.insertText(row({ ...cut, idNumber: whole }))
  await button(page, texts.check).click()
  await button(page, submit(3)).click()
  await expect(dialog).toContainText(fillText(texts.otherIdLines, { lines: '2' }))
  await expect(dialog).not.toContainText(whole)
  await button(page, messages.warning.continue).click()
  const done = page.locator('[tabindex="-1"]').filter({ has: page.getByRole('heading', { name: fillText(texts.done, { count: 3 }) }) })
  await expect(done).toBeFocused()
  await expect(dialog).toBeHidden()
  expect(await db.user.count({ where: { phoneNumber: phones } })).toBe(3)

  for (const who of [foreign, { ...cut, idNumber: whole }]) {
    const context = await browser.newContext()
    await logIn(await context.newPage(), who)
    await context.close()
  }
})

test('300 lines stay usable: the button is above them, and the text scrolls inside its field', async ({ page }) => {
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts/create-many')
  const lines = Array.from({ length: 300 }, (_, index) => `عبد الرحمن بن محمد التميمي ${index}\t0599123456\t${700000000 + index}`)
  await area(page).fill(lines.join('\n'))
  await page.getByLabel(messages.accounts.role).selectOption('TEACHER')
  await button(page, texts.check).click()
  await expect(button(page, submit(300))).toBeInViewport()
  await expect(card(page, 300)).toHaveCount(1)
  expect((await area(page).boundingBox())!.height).toBeLessThanOrEqual(page.viewportSize()!.height / 2 + 1)
  await expectNoSidewaysScroll(page)

  await area(page).fill([...lines, lines[0]].join('\n'))
  await button(page, texts.check).click()
  await expect(page.getByText(texts.tooMany)).toBeVisible()
  await expect(area(page)).toBeFocused()
})
