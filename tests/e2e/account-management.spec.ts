import { expect, type Browser, type Locator, type Page } from '@playwright/test'
import { ADMIN, logIn, messages, submitLogin, type Account } from './accounts'
import { db, insertAccount, newPerson } from './db'
import { watchResponses } from './secrets'
import { test } from './test'

const texts = messages.accounts
const { phoneNumber, idNumber } = messages.fields

test.afterAll(() => db.$disconnect())

const person = (number: number, role: 'TEACHER' | 'STUDENT' = 'STUDENT') =>
  newPerson(test.info(), 1, number, role)

// Cards on a phone, and rows of a table on a computer (19.9). Only one of them is shown
const row = (page: Page, who: Account) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: who.fullName, exact: true }) })
    .or(page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: who.fullName, exact: true }) }))

const names = (page: Page) => {
  const main = page.getByRole('main')
  return main.getByRole('listitem').getByRole('heading').or(main.getByRole('rowheader'))
}

/** Another browser, where this person is logged in */
async function session(browser: Browser, who: Account) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await logIn(page, who)
  return { page, close: () => context.close() }
}

async function expectLoggedOut(page: Page) {
  await page.reload()
  await expect(page).toHaveURL('/login?expired=1')
}

async function expectStillLoggedIn(page: Page, who: Account) {
  await page.reload()
  await expect(page).toHaveURL(who.home)
}

async function expectLoginRefused(browser: Browser, who: Account, message: string) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/login')
  await submitLogin(page, who)
  await expect(page.getByRole('main').getByText(message)).toBeVisible()
  await expect(page).toHaveURL('/login')
  await context.close()
}

type Filters = { search?: string; role?: 'ADMIN' | 'TEACHER' | 'STUDENT' | ''; status?: 'active' | 'inactive' | '' }

async function search(page: Page, { search = '', role = '', status = '' }: Filters) {
  const form = page.getByRole('search')
  const fields = [form.getByLabel(texts.list.search), form.getByLabel(texts.role), form.getByLabel(texts.status)]
  const asked = [search, role, status]
  const shown = await Promise.all(fields.map((field) => field.inputValue()))
  const old = await form.elementHandle()
  await fields[0].fill(search)
  await fields[1].selectOption(role)
  await fields[2].selectOption(status)
  const answered = page.waitForResponse((response) => response.request().method() === 'POST')
  await form.getByRole('button', { name: texts.list.submit, exact: true }).click()
  await (await answered).finished()
  // The new list comes together with a new form. The next search must not be typed into the old one
  if (asked.some((value, index) => value !== shown[index])) await expect.poll(() => old!.evaluate((node) => node.isConnected)).toBe(false)
  await expect(fields[0]).toHaveValue(search)
}

const accountList = (page: Page, who: Account) => async () => {
  await page.goto('/admin/accounts')
  await search(page, { search: who.fullName })
  await expect(names(page)).toHaveText([who.fullName])
}

/** Opens the dialog of one button. A click before the page is ready does nothing, so it is tried again. */
async function openDialog(page: Page, who: Account, action: string): Promise<Locator> {
  const dialog = page.getByRole('dialog')
  await expect(async () => {
    await row(page, who).getByRole('button', { name: `${action}: ${who.fullName}` }).click()
    await expect(dialog).toBeVisible({ timeout: 1000 })
  }).toPass()
  return dialog
}

const deactivatedAt = async (id: string) =>
  (await db.user.findUniqueOrThrow({ where: { id }, select: { deactivatedAt: true } })).deactivatedAt

test('admin creates a student, who logs in immediately, and no page shows the ID number again', async ({
  browser,
  page,
}) => {
  const student = person(1)
  const responses = watchResponses(page)
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts')
  await page.getByRole('link', { name: texts.create.title }).click()
  await expect(page).toHaveURL('/admin/accounts/create')

  await page.getByLabel(texts.fullName).fill(student.fullName)
  await page.getByLabel(phoneNumber).fill(student.phoneNumber)
  await page.getByLabel(idNumber).fill(student.idNumber)
  await page.getByLabel(texts.role).selectOption('STUDENT')
  await page.getByRole('button', { name: texts.create.title }).click()

  await expect(page.getByRole('heading', { name: `${texts.create.done} ${student.fullName}` })).toBeVisible()
  await expect(page.getByText(texts.create.canLogIn)).toBeVisible()
  const expectNoIdNumber = async () => expect(await page.content()).not.toContain(student.idNumber)
  await expectNoIdNumber()

  // An empty form, not one that still holds what was typed
  await page.getByRole('button', { name: texts.create.another }).click()
  await expect(page.getByLabel(idNumber)).toHaveValue('')
  await expectNoIdNumber()

  const other = await session(browser, student)
  await other.close()

  await accountList(page, student)()
  await expect(row(page, student)).toContainText(`****${student.idNumber.slice(-4)}`)
  await expect(row(page, student)).toContainText(messages.roles.STUDENT)
  await expectNoIdNumber()

  await row(page, student).getByRole('link', { name: `${texts.edit.open}: ${student.fullName}` }).click()
  await expect(page.getByLabel(texts.edit.newIdNumber)).toHaveValue('')
  await expectNoIdNumber()

  await responses.check([student.idNumber, ADMIN.idNumber])
})

test('search by name and phone number, and the filters of role and status', async ({ page }) => {
  const teacher = person(10, 'TEACHER')
  const student = person(11)
  const inactive = person(12)
  await insertAccount(teacher, 'TEACHER')
  const { createdAt } = await db.user.findUniqueOrThrow({ where: { id: await insertAccount(student) } })
  // Surely newer: two accounts can be created in the same millisecond, and then their random IDs give the order
  await db.user.update({
    where: { id: await insertAccount(inactive) },
    data: { deactivatedAt: new Date(), createdAt: new Date(createdAt.getTime() + 1) },
  })
  // The part of the name that the three have, and no other account
  const shared = teacher.fullName.slice(0, -1)
  const all = [teacher.fullName, inactive.fullName, student.fullName]

  await logIn(page, ADMIN)
  await page.goto('/admin/accounts')
  const expectList = async (filters: Filters, expected: string[]) => {
    await search(page, filters)
    await expect(names(page)).toHaveText(expected)
    await expect(page.getByText(`${texts.list.count} ${expected.length}`, { exact: true })).toBeVisible()
  }

  // Teachers first, then the newest first
  await expectList({ search: shared }, all)
  // A phone number can be searched, so the text is never in the URL
  await expectList({ search: student.phoneNumber.slice(3) }, [student.fullName])
  await expect(page).toHaveURL('/admin/accounts')
  const arabic = student.phoneNumber.replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)])
  await expectList({ search: arabic }, [student.fullName])

  await expectList({ search: shared, role: 'TEACHER' }, [teacher.fullName])
  await expect(page).toHaveURL('/admin/accounts?role=TEACHER')
  await expectList({ search: shared, status: 'inactive' }, [inactive.fullName])
  await expect(row(page, inactive)).toContainText(texts.inactive)
  await expectList({ search: shared, status: 'active' }, [teacher.fullName, student.fullName])
  await expectList({ search: shared, role: 'STUDENT', status: 'active' }, [student.fullName])

  await search(page, { search: shared, role: 'ADMIN' })
  await expect(page.getByText(texts.list.empty)).toBeVisible()
  await expect(names(page)).toHaveCount(0)

  await page.getByRole('button', { name: texts.list.clear }).click()
  await expect(page).toHaveURL('/admin/accounts')
  await expect(page.getByRole('search').getByLabel(texts.list.search)).toHaveValue('')
  await expect(row(page, teacher)).toBeVisible()
})

test('the search finds a name in every spelling', async ({ page }) => {
  const [first, second] = [person(13), person(14)]
  const code = first.fullName.match(/\d+$/)![0]
  first.fullName = `أحمد مُصطفى عطيّة ${code}`
  second.fullName = `احمد مصطفي عطيه ${code}`
  for (const who of [first, second]) await insertAccount(who)
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts')
  for (const spelling of ['احمد مصطفي عطيه', 'أحمد مصطفى عطية', 'أحـمد مُصطفي عطيه']) {
    await search(page, { search: `${spelling} ${code}` })
    await expect(names(page)).toHaveText([second.fullName, first.fullName])
    await expect(page).toHaveURL('/admin/accounts')
  }
})

test('20 accounts on a page, with the previous, next and numbered pages', async ({ page }) => {
  const people = Array.from({ length: 21 }, (_, index) => person(20 + index))
  for (const who of people) await insertAccount(who)
  // All 21 numbers start the same, and no other account has this start: 0597, the file, viewport and run
  const shared = people[0].phoneNumber.slice(0, 8)
  const found = await db.user.count({ where: { phoneNumber: { startsWith: shared } } })

  await logIn(page, ADMIN)
  await page.goto('/admin/accounts')
  await search(page, { search: shared })
  const pages = page.getByRole('navigation', { name: messages.pagination.label })
  const { previous, next, page: pageName } = messages.pagination
  await expect(names(page)).toHaveCount(20)
  await expect(pages.getByRole('link', { name: previous })).toHaveCount(0)

  await pages.getByRole('link', { name: next }).click()
  await expect(page).toHaveURL('/admin/accounts?page=2')
  await expect(names(page)).toHaveCount(found - 20)
  await expect(pages.getByRole('link', { name: `${pageName} 2` })).toHaveAttribute('aria-current', 'page')
  await expect(pages.getByRole('link', { name: next })).toHaveCount(0)

  await pages.getByRole('link', { name: previous }).click()
  await expect(names(page)).toHaveCount(20)
  await pages.getByRole('link', { name: `${pageName} 2` }).click()
  await expect(names(page)).toHaveCount(found - 20)
})

test('editing: a new name keeps the session, a new phone or ID number ends it', async ({ browser, page }) => {
  const student = person(50)
  const id = await insertAccount(student)
  const responses = watchResponses(page)
  const theirs = await session(browser, student)
  await logIn(page, ADMIN)

  const save = async (field: string, value: string) => {
    await page.goto(`/admin/accounts/${id}/edit`)
    await page.getByLabel(field).fill(value)
    await page.getByRole('button', { name: texts.edit.submit }).click()
    await expect(page.getByRole('status').filter({ hasText: texts.edit.saved })).toBeVisible()
  }

  const renamed = { ...student, fullName: `${student.fullName} معدل` }
  await save(texts.fullName, renamed.fullName)
  await expectStillLoggedIn(theirs.page, renamed)

  const moved = { ...renamed, phoneNumber: person(51).phoneNumber }
  await save(phoneNumber, moved.phoneNumber)
  await expectLoggedOut(theirs.page)
  await expectLoginRefused(browser, renamed, messages.auth.invalidCredentials)
  await logIn(theirs.page, moved)

  const changed = { ...moved, idNumber: person(52).idNumber }
  await save(texts.edit.newIdNumber, changed.idNumber)
  expect(await page.content()).not.toContain(changed.idNumber)
  await expect(page.getByRole('main')).toContainText(`****${changed.idNumber.slice(-4)}`)
  await expectLoggedOut(theirs.page)
  await expectLoginRefused(browser, moved, messages.auth.invalidCredentials)
  await logIn(theirs.page, changed)

  await theirs.close()
  await responses.check([student.idNumber, changed.idNumber, ADMIN.idNumber])
})

test('deactivate and reactivate with the dialog, and a cancelled dialog changes nothing', async ({
  browser,
  page,
}) => {
  const student = person(60)
  const id = await insertAccount(student)
  const theirs = await session(browser, student)
  await logIn(page, ADMIN)
  const find = accountList(page, student)
  await find()

  const sent: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET') sent.push(request.url())
  })

  /** Both ways out of the dialog. Neither sends anything or changes the account. */
  const cancel = async (action: string, title: string) => {
    const before = await deactivatedAt(id)
    sent.length = 0
    let dialog = await openDialog(page, student, action)
    await expect(dialog).toContainText(`${title} ${student.fullName}`)
    await dialog.getByRole('button', { name: messages.ui.cancel }).click()
    await expect(dialog).toBeHidden()

    dialog = await openDialog(page, student, action)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    expect(sent).toEqual([])
    expect(await deactivatedAt(id)).toEqual(before)
  }

  const confirm = async (action: string, done: string) => {
    const dialog = await openDialog(page, student, action)
    await dialog.getByRole('button', { name: action, exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('status').filter({ hasText: `${done} ${student.fullName}` })).toBeFocused()
  }

  await cancel(texts.deactivate.open, texts.deactivate.title)
  await expectStillLoggedIn(theirs.page, student)

  await confirm(texts.deactivate.open, texts.deactivate.done)
  await expect(row(page, student)).toContainText(texts.inactive)
  expect(await deactivatedAt(id)).not.toBeNull()
  await expectLoggedOut(theirs.page)
  await expectLoginRefused(browser, student, messages.auth.accountInactive)

  await cancel(texts.reactivate.open, texts.reactivate.title)
  await confirm(texts.reactivate.open, texts.reactivate.done)
  await expect(row(page, student).getByText(texts.active, { exact: true })).toBeVisible()
  expect(await deactivatedAt(id)).toBeNull()
  await logIn(theirs.page, student)
  await theirs.close()

  // Admin cannot deactivate their own account
  await search(page, { search: ADMIN.fullName })
  await expect(row(page, ADMIN).getByRole('link')).toHaveCount(1)
  await expect(row(page, ADMIN).getByRole('button')).toHaveCount(0)
})
