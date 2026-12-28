import { expect, type Page, type TestInfo } from '@playwright/test'
import { fillText } from '../../src/lib/i18n'
import { ADMIN, logIn, messages } from './accounts'
import {
  currentYear, daysAgoIn, db, insertAccount, insertMember, insertStructureClass, newPerson, projectNumber,
} from './db'
import { expectNoSidewaysScroll, ready } from './lecture-checks'
import { test } from './test'

// Spec 2, task 53: the admin works with the students of a class. The mobile project is 360 × 640

const t = messages.academics
const w = messages.warning

test.afterAll(() => db.$disconnect())

/** Class A with 4 subjects in the first semester, and class B that shares the first of them and has one more */
async function twoClasses(testInfo: TestInfo, number: number) {
  const code = `${number}${projectNumber(testInfo) + 1}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  const year = await currentYear()
  const a = await insertStructureClass(year.id, `صف أ ${code}`, 1, [1, 2, 3, 4].map((n) => ({ name: `تفسير ${code}-${n}` })))
  const b = await insertStructureClass(year.id, `صف ب ${code}`, 1, [
    { name: a.offerings[0].name, offeringId: a.offerings[0].id },
    { name: `حديث ${code}` },
  ])
  let count = 0
  const student = async () => {
    const person = newPerson(testInfo, 13, number * 10 + ++count)
    return { id: await insertAccount(person), name: person.fullName }
  }
  return { a, b, student, ago: (days: number) => daysAgoIn(year, days) }
}

const membershipsOf = async (studentId: string) =>
  (await db.classMembership.findMany({ where: { studentId }, orderBy: { startedOn: 'asc' } })).map((m) => ({
    classId: m.classId,
    ended: m.endedOn !== null,
    mistake: m.mistakeActionId !== null,
  }))

const activeSubjects = (studentId: string) => db.enrollment.count({ where: { studentId, endedOn: null } })

/** A button of one membership, named with the student and the class */
const actionFor = (page: Page, action: string, name: string, className: string) =>
  page.getByRole('button', { name: fillText(t.pages.actionsFor, { action, name: `${name} (${className})` }), exact: true })

/** Opens the menu of one student on the page of a class (18.12). A click before the page is ready does nothing */
async function openMenu(page: Page, name: string, className: string) {
  const trigger = actionFor(page, t.action.menu, name, className)
  const menu = page.getByRole('menu')
  await expect(async () => {
    await trigger.click()
    await expect(menu).toBeVisible({ timeout: 1000 })
  }).toPass()
  return { trigger, item: (action: string) => menu.getByRole('menuitem', { name: action, exact: true }) }
}

const day = (value: string) => new Date(`${value}T00:00:00Z`).getTime()

test('the student picker finds a name in every spelling, in Arabic order', async ({ page }, testInfo) => {
  const { a, student } = await twoClasses(testInfo, 8)
  const code = a.name.match(/\d+$/)![0]
  const spellings = [`أحمد همزة ${code} ا`, `احمد همزه ${code} ب`]
  for (const fullName of [...spellings].reverse()) await db.user.update({ where: { id: (await student()).id }, data: { fullName } })
  await logIn(page, ADMIN)
  await page.goto(`/admin/classes/${a.id}/students/add`)
  await ready(page.getByRole('button', { name: t.new.addStudents }))
  await page.getByLabel(t.pages.studentSearch).fill(`احمد همزة ${code}`)
  await page.getByRole('button', { name: t.pages.search }).click()
  const boxes = page.getByRole('checkbox', { name: /همز/ })
  await expect(boxes).toHaveCount(2)
  await expect(boxes.nth(0)).toHaveAccessibleName(new RegExp(spellings[0]))
  await expect(boxes.nth(1)).toHaveAccessibleName(new RegExp(spellings[1]))
  await expect(page).toHaveURL(`/admin/classes/${a.id}/students/add`)
  await expectNoSidewaysScroll(page)
})

test('admin adds students with a warning, records a leaving and undoes it', async ({ page }, testInfo) => {
  const { a, student, ago } = await twoClasses(testInfo, 0)
  const [first, second] = [await student(), await student()]
  await logIn(page, ADMIN)
  await page.goto(`/admin/classes/${a.id}/students/add`)
  const submit = page.getByRole('button', { name: t.new.addStudents })
  await ready(submit)

  await submit.click()
  await expect(page.getByText(t.pages.studentsRequired)).toBeVisible()
  // The search is by name, and the choice stays while admin searches again
  for (const person of [first, second]) {
    await page.getByLabel(t.pages.studentSearch).fill(person.name)
    await page.getByRole('button', { name: t.pages.search }).click()
    // Only when the answer is there: it replaces the search field
    await expect(page.getByRole('checkbox', { name: /حساب فحص/ })).toHaveCount(1)
    await expect(page.getByRole('checkbox', { name: new RegExp(person.name) })).toBeVisible()
    await page.getByRole('checkbox', { name: new RegExp(person.name) }).check()
  }
  await expect(page.getByText(fillText(t.new.selected, { count: 2 }))).toBeVisible()
  await page.getByLabel(t.new.startDate).fill(ago(30))
  await expectNoSidewaysScroll(page)

  await submit.click()
  const dialog = page.getByRole('dialog')
  for (const person of [first, second]) {
    await expect(dialog.getByRole('heading', { name: person.name })).toBeVisible()
  }
  await expect(dialog.getByText(fillText(w.W1, { count: 4 }))).toHaveCount(2)
  await expect(dialog.getByRole('button', { name: w.continue })).toBeInViewport({ ratio: 1 })
  await expectNoSidewaysScroll(page)
  await dialog.getByRole('button', { name: messages.ui.cancel }).click()
  await expect(dialog).toBeHidden()
  await expect(submit).toBeFocused()
  // Nothing was saved and everything is still chosen
  expect(await membershipsOf(first.id)).toEqual([])
  await expect(page.getByText(fillText(t.new.selected, { count: 2 }))).toBeVisible()
  await expect(page.getByLabel(t.new.startDate)).toHaveValue(ago(30))

  await submit.click()
  await dialog.getByRole('button', { name: w.continue }).dblclick()
  await expect(page.getByText(fillText(t.pages.addedCount, { count: 2 }))).toBeVisible()
  for (const person of [first, second]) {
    expect(await membershipsOf(person.id)).toEqual([{ classId: a.id, ended: false, mistake: false }])
    expect(await activeSubjects(person.id)).toBe(4)
  }

  // Leaving, with a day in the past
  await page.goto(`/admin/classes/${a.id}`)
  const { trigger, item } = await openMenu(page, first.name, a.name)
  await item(t.action.left).click()
  await dialog.getByRole('button', { name: t.action.left }).click()
  await expect(dialog.getByText(t.reasonRequired)).toBeVisible()
  await dialog.getByLabel(t.new.reason).fill('انتقل إلى مدينة أخرى')
  // A day before the start is refused, and the dialog keeps what was typed
  await dialog.getByLabel(t.new.endDate).fill(new Date(day(ago(30)) - 86_400_000).toISOString().slice(0, 10))
  await dialog.getByRole('button', { name: t.action.left }).click()
  await expect(dialog.getByText(t.endDateInvalid)).toBeVisible()
  await expect(dialog.getByLabel(t.new.reason)).toHaveValue('انتقل إلى مدينة أخرى')
  await dialog.getByLabel(t.new.endDate).fill(ago(10))
  await expectNoSidewaysScroll(page)
  await dialog.getByRole('button', { name: t.action.left }).click()
  await expect(dialog).toBeHidden()
  const card = page.getByRole('listitem').filter({ hasText: first.name }).first()
  await expect(card).toContainText(t.status.LEFT)
  const ended = await db.classMembership.findFirstOrThrow({ where: { studentId: first.id } })
  expect(ended.endedOn?.getTime()).toBe(day(ago(10)))
  expect(await activeSubjects(first.id)).toBe(0)

  // Undo: the warning of the 4 subjects comes again
  await openMenu(page, first.name, a.name)
  await item(t.action.undo).click()
  await dialog.getByRole('button', { name: t.pages.undoLast }).click()
  await expect(dialog.getByText(fillText(w.W1, { count: 4 }))).toBeVisible()
  await dialog.getByRole('button', { name: messages.ui.cancel }).click()
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
  expect(await activeSubjects(first.id)).toBe(0)

  await openMenu(page, first.name, a.name)
  await item(t.action.undo).click()
  await dialog.getByRole('button', { name: t.pages.undoLast }).click()
  await dialog.getByRole('button', { name: w.continue }).click()
  await expect(card).toContainText(t.status.CURRENT)
  await openMenu(page, first.name, a.name)
  await expect(item(t.action.left)).toBeVisible()
  expect(await activeSubjects(first.id)).toBe(4)
})

test('admin transfers a student, undoes it, and marks the other class as added by mistake', async ({ page }, testInfo) => {
  const { a, b, student, ago } = await twoClasses(testInfo, 1)
  const person = await student()
  await insertMember(person.id, a.id, a.offerings.map((o) => o.id), ago(30))
  await logIn(page, ADMIN)
  await page.goto(`/admin/students/${person.id}/transfer`)
  const show = page.getByRole('button', { name: t.pages.showPlan })
  await ready(show)
  await page.getByLabel(t.pages.targetClass).selectOption(b.id)
  await page.getByLabel(t.new.transferDate).fill(ago(5))
  await show.click()

  // What happens to each subject, before admin confirms (13.8)
  const plan = (title: string) => page.locator('form').filter({ has: page.getByRole('button', { name: t.new.transfer }) })
    .getByRole('heading', { name: title }).locator('..')
  await expect(plan(t.new.moves)).toContainText(a.offerings[0].name)
  for (const offering of a.offerings.slice(1)) await expect(plan(t.new.ends)).toContainText(offering.name)
  await expect(page.getByRole('checkbox', { name: new RegExp(b.offerings[1].name) })).toBeChecked()
  await expectNoSidewaysScroll(page)
  expect(await membershipsOf(person.id)).toHaveLength(1)

  await page.getByRole('button', { name: t.new.transfer }).click()
  await expect(page.getByText(t.pages.transferDone)).toBeVisible()
  expect(await membershipsOf(person.id)).toEqual([
    { classId: a.id, ended: true, mistake: false },
    { classId: b.id, ended: false, mistake: false },
  ])
  expect(await activeSubjects(person.id)).toBe(2)

  await page.getByRole('link', { name: t.pages.toRecord }).last().click()
  const undo = actionFor(page, t.action.undo, person.name, a.name)
  // The class before the transfer is an earlier one, so it is closed
  const earlier = page.getByRole('article').filter({ has: page.getByRole('heading', { name: new RegExp(a.name) }) }).locator('summary')
  await ready(earlier)
  await expect(undo).toBeHidden()
  await earlier.click()
  await undo.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: t.pages.undoLast }).click()
  await dialog.getByRole('button', { name: w.continue }).click()
  const offer = page.getByText(fillText(t.pages.wasMovedTo, { class: b.name }))
  await expect(offer).toBeVisible()
  await offer.locator('..').getByRole('button', { name: t.action.mistake }).click()
  await dialog.getByRole('button', { name: t.action.mistake }).click()
  await expect(dialog).toBeHidden()
  await expect(offer).toBeHidden()
  await expect.poll(() => membershipsOf(person.id)).toEqual([
    { classId: a.id, ended: false, mistake: false },
    { classId: b.id, ended: true, mistake: true },
  ])
  expect(await activeSubjects(person.id)).toBe(4)
  await expectNoSidewaysScroll(page)
})

test('admin gives a student one subject', async ({ page }, testInfo) => {
  const { a, student } = await twoClasses(testInfo, 2)
  const person = await student()
  await logIn(page, ADMIN)
  await page.goto(`/admin/students/${person.id}/subjects/add`)
  const submit = page.getByRole('button', { name: t.new.addSubject })
  await ready(submit)
  await submit.click()
  await expect(page.getByText(messages.ui.fieldRequired).first()).toBeVisible()
  await page.getByRole('radio', { name: new RegExp(`${a.offerings[0].name}.*${a.name}`) }).check()
  // Without a class of the student no rule gives the year, so admin chooses it
  await expect(page.getByLabel(t.new.countedYear)).toHaveValue('')
  await submit.click()
  await expect(page.getByText(t.studyYearRequired)).toBeVisible()
  expect(await activeSubjects(person.id)).toBe(0)
  await page.getByLabel(t.new.countedYear).selectOption('2')
  await expectNoSidewaysScroll(page)
  await submit.click()
  await expect(page.getByText(t.new.saved)).toBeVisible()
  await page.getByRole('link', { name: t.pages.toRecord }).last().click()
  await expect(page.getByText(t.kind.SUBJECT_ONLY, { exact: false }).first()).toBeVisible()
  await expect(page.getByText(a.offerings[0].name).first()).toBeVisible()
  expect(await activeSubjects(person.id)).toBe(1)
})

test('a warning that changed while the dialog was open is shown again', async ({ page }, testInfo) => {
  const { a, student } = await twoClasses(testInfo, 3)
  const subject = a.offerings[1]
  const join = async () => {
    const person = await student()
    await insertMember(person.id, a.id, [subject.id])
  }
  await join()
  await join()
  const removed = () => db.classSubject.count({ where: { classId: a.id, removedAt: { not: null } } })
  await logIn(page, ADMIN)
  await page.goto(`/admin/classes/${a.id}`)
  const remove = page.getByRole('button', { name: `${t.pages.removeSubject}: ${subject.name}` })
  await ready(remove)
  const dialog = page.getByRole('dialog')
  await remove.click()
  await dialog.getByRole('button', { name: t.action.removed }).click()
  await expect(dialog.getByText(fillText(w.W5, { count: 2 }))).toBeVisible()

  await join()
  await dialog.getByRole('button', { name: w.continue }).click()
  await expect(dialog.getByText(fillText(w.W5, { count: 3 }))).toBeVisible()
  expect(await removed()).toBe(0)

  await dialog.getByRole('button', { name: messages.ui.cancel }).click()
  await expect(dialog).toBeHidden()
  await expect(remove).toBeFocused()

  await remove.click()
  await dialog.getByRole('button', { name: t.action.removed }).click()
  await dialog.getByRole('button', { name: w.continue }).click()
  await expect(remove).toHaveCount(0)
  expect(await removed()).toBe(1)
  expect(await db.enrollment.count({ where: { offeringId: subject.id, endedOn: null } })).toBe(0)
})
