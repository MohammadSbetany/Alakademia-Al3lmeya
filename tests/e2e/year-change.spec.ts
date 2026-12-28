import { expect, type Page } from '@playwright/test'
import { classText } from '../../src/components/academics/ClassName'
import { fillText } from '../../src/lib/i18n'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertAccount, insertMember, insertStructureClass, newPerson, projectNumber, pastOrFutureYear } from './db'
import { expectNoSidewaysScroll, ready } from './lecture-checks'
import { test } from './test'

// Spec 2, task 54: the year results, the waiting list and the placement. The mobile project is 360 × 640

const t = messages.academics
const w = messages.warning

test.afterAll(() => db.$disconnect())

test('admin records results, sets the next class and places the students in the new year', async ({ page, browser }, testInfo) => {
  const viewport = projectNumber(testInfo)
  const code = `${viewport}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  // A year that has ended, so there is no warning about it, and a later one that has not started
  const oldYear = await pastOrFutureYear(2016 + viewport * 2 + testInfo.repeatEachIndex * 4)
  const newYear = await pastOrFutureYear(2032 + viewport + testInfo.repeatEachIndex * 2)

  const old = await insertStructureClass(oldYear.id, `صف قديم ${code}`, 2, [{ name: `أصول ${code}` }, { name: `سيرة ${code}` }, { name: `لغة ${code}` }])
  const third = await insertStructureClass(newYear.id, `صف ثالث ${code}`, 3, [{ name: `مقاصد ${code}` }])
  const otherThird = await insertStructureClass(newYear.id, `صف ثالث آخر ${code}`, 3)
  // The second year again, with one of the two subjects of the old class
  const again = await insertStructureClass(newYear.id, `صف إعادة ${code}`, 2, [
    { name: old.offerings[0].name, subjectId: old.offerings[0].subjectId },
    { name: old.offerings[2].name, subjectId: old.offerings[2].subjectId },
  ])
  const people = []
  for (let i = 1; i <= 4; i++) {
    const person = newPerson(testInfo, 14, i)
    const id = await insertAccount(person)
    await insertMember(id, old.id, old.offerings.map((o) => o.id), `${oldYear.startDate.getUTCFullYear()}-09-01`, 2)
    people.push({ ...person, id })
  }
  const passed = people.slice(0, 3)
  const stays = people[3]
  // The student who stays failed the first subject and passed the third one. All of the grade is from the activities
  await db.offering.updateMany({ where: { id: { in: old.offerings.map((o) => o.id) } }, data: { activitiesPercentage: 100 } })
  const { id: savedById } = await db.user.findFirstOrThrow({ where: { role: 'ADMIN' }, select: { id: true } })
  for (const [index, value] of [[0, 40], [2, 80]]) {
    const { id: enrollmentId, offeringId } = await db.enrollment.findFirstOrThrow({
      where: { studentId: stays.id, offeringId: old.offerings[index].id },
    })
    await db.enteredGrade.create({ data: { enrollmentId, offeringId, number: 1, value, outOf: 100, savedById, savedAt: new Date() } })
    await db.gradeRelease.create({ data: { enrollmentId, releasedAt: new Date(), releasedById: savedById } })
  }
  const classOf = async (studentId: string) =>
    (await db.classMembership.findFirst({ where: { studentId, endedOn: null, result: null } }))?.classId ?? null

  await logIn(page, ADMIN)
  await page.goto(`/admin/classes/${old.id}/results`)
  const record = page.getByRole('button', { name: t.new.recordResult })
  await ready(record)
  const box = (name: string) => page.getByRole('checkbox', { name: new RegExp(name) })
  const dialog = page.getByRole('dialog')
  for (const person of passed) await box(person.fullName).check()
  await record.click()
  await expect(page.getByText(t.pages.resultRequired)).toBeVisible()
  await page.getByRole('radio', { name: t.result.PASSED }).check()
  await record.click()
  // The subjects have no grades (spec 8)
  for (const person of passed) await expect(dialog.getByRole('heading', { name: person.fullName })).toBeVisible()
  await expect(dialog).toContainText(old.offerings[0].name)
  await expectNoSidewaysScroll(page)
  await dialog.getByRole('button', { name: messages.ui.cancel }).click()
  await expect(dialog).toBeHidden()
  await expect(record).toBeFocused()
  for (const person of passed) await expect(box(person.fullName)).toBeChecked()
  expect(await db.classMembership.count({ where: { classId: old.id, result: { not: null } } })).toBe(0)
  await record.click()
  await dialog.getByRole('button', { name: w.continue }).dblclick()
  await expect(page.getByText(t.new.saved)).toBeVisible()

  await box(stays.fullName).check()
  await page.getByRole('radio', { name: t.result.STAYED }).check()
  await record.click()
  await dialog.getByRole('button', { name: w.continue }).click()
  await expect(page.getByText(t.new.saved)).toBeVisible()
  await expectNoSidewaysScroll(page)

  // The waiting list, before the class has a next class
  const card = (of: Page, name: string) => of.getByRole('listitem').filter({ has: of.getByRole('checkbox', { name: new RegExp(name) }) })
  await page.goto('/admin/waiting')
  await expect(card(page, passed[0].fullName)).toContainText(t.waiting.nextClass)
  await expect(card(page, passed[0].fullName)).toContainText(t.waiting.recitation)
  await expect(card(page, stays.fullName)).toContainText(t.waiting.chooseClass)
  await expect(card(page, stays.fullName)).toContainText(old.name)
  await expectNoSidewaysScroll(page)

  // The next class, twice in a row
  await page.goto(`/admin/classes/${old.id}`)
  const form = page.locator('form').filter({ has: page.getByLabel(t.action.nextClass) })
  const save = form.getByRole('button', { name: messages.ui.save })
  await ready(save)
  const nextClassOf = async () => (await db.class.findUniqueOrThrow({ where: { id: old.id } })).nextClassId
  for (const next of [otherThird, third]) {
    await form.getByLabel(t.action.nextClass).selectOption(next.id)
    await expect(form.getByText(t.new.saved)).toHaveCount(0)
    await save.click()
    await expect(form.getByText(t.new.saved)).toBeVisible()
    expect(await nextClassOf()).toBe(next.id)
  }
  // An old page does not overwrite what was chosen meanwhile
  await db.class.update({ where: { id: old.id }, data: { nextClassId: otherThird.id } })
  await form.getByLabel(t.action.nextClass).selectOption('')
  await save.click()
  await expect(form.getByText(t.staleData)).toBeVisible()
  expect(await nextClassOf()).toBe(otherThird.id)
  await page.reload()
  await ready(save)
  await expect(form.getByLabel(t.action.nextClass)).toHaveValue(otherThird.id)
  await form.getByLabel(t.action.nextClass).selectOption(third.id)
  await save.click()
  await expect(form.getByText(t.new.saved)).toBeVisible()

  // Two students at once, with W11 for each
  await page.goto('/admin/waiting')
  const place = page.getByRole('button', { name: t.new.placeSelected })
  await ready(place)
  await expect(card(page, passed[0].fullName)).not.toContainText(t.waiting.nextClass)
  for (const person of passed.slice(0, 2)) await box(person.fullName).check()
  const target = await db.class.findUniqueOrThrow({ where: { id: third.id }, include: { academicYear: true } })
  const targetText = classText({
    id: third.id, name: third.name, studyYear: 3,
    year: { id: newYear.id, name: `${target.academicYear.startDate.getUTCFullYear()}-${target.academicYear.endDate.getUTCFullYear()}` },
  })
  await page.getByLabel(t.pages.targetClass).selectOption({ label: targetText })
  await place.click()
  await expect(dialog.getByText(w.W11)).toHaveCount(2)
  await expectNoSidewaysScroll(page)
  await dialog.getByRole('button', { name: w.continue }).dblclick()
  await expect(page.getByText(fillText(t.new.placedCount, { count: 2 }))).toBeVisible()
  for (const person of passed.slice(0, 2)) expect(await classOf(person.id)).toBe(third.id)
  await expect(box(passed[0].fullName)).toHaveCount(0)

  // The third one: W11, then the recitation, then no W11
  const last = passed[2]
  const openPlacement = async () => {
    await page.goto(`/admin/students/${last.id}/place`)
    const show = page.getByRole('button', { name: t.pages.showPlan })
    await ready(show)
    // The next class of the old one is chosen already (15.4)
    await expect(page.getByLabel(t.pages.targetClass)).toHaveValue(third.id)
    await show.click()
    await expect(page.getByRole('checkbox', { name: new RegExp(third.offerings[0].name) })).toBeChecked()
  }
  const placeOne = page.getByRole('button', { name: t.new.place })
  await openPlacement()
  await placeOne.click()
  await expect(dialog.getByText(w.W11)).toBeVisible()
  await dialog.getByRole('button', { name: messages.ui.cancel }).click()
  await expect(placeOne).toBeFocused()
  expect(await classOf(last.id)).toBeNull()

  await page.goto(`/admin/students/${last.id}`)
  const recite = page.getByRole('button', { name: t.pages.recordRecitation })
  await ready(recite)
  await page.getByRole('radio', { name: t.recitation.PASSED, exact: true }).check()
  await recite.click()
  await expect(page.getByText(t.new.saved)).toBeVisible()
  // A result by hand is placed by admin, also after the recitation
  expect(await classOf(last.id)).toBeNull()

  await openPlacement()
  await placeOne.click()
  await expect(page.getByText(t.new.placed)).toBeVisible()
  await expect(dialog).toBeHidden()
  expect(await classOf(last.id)).toBe(third.id)

  // The student who stays, with a repeat
  await page.goto(`/admin/students/${stays.id}/place`)
  const show = page.getByRole('button', { name: t.pages.showPlan })
  await ready(show)
  // 15.5: no class is chosen for this result
  await expect(page.getByLabel(t.pages.targetClass)).toHaveValue('')
  await page.getByLabel(t.pages.targetClass).selectOption(again.id)
  await show.click()
  // 15.15: the failed subject is repeated without a click, the passed one is not, and admin can change both
  const repeat = page.getByLabel(old.offerings[0].name)
  const start = `${again.offerings[0].id} ${again.id}`
  await expect(repeat).toHaveValue(start)
  await expect(page.getByText(messages.grades.failed, { exact: true })).toBeVisible()
  await expect(page.getByLabel(old.offerings[2].name)).toHaveValue('')
  await expect(page.getByText(t.new.noRepeatOffering)).toBeVisible()
  await repeat.selectOption('')
  await expect(repeat).toHaveValue('')
  await repeat.selectOption(start)
  await expectNoSidewaysScroll(page)
  await placeOne.click()
  await expect(page.getByText(t.new.placed)).toBeVisible()
  expect(await classOf(stays.id)).toBe(again.id)
  const repeated = await db.enrollment.findMany({ where: { studentId: stays.id, countedYearSource: 'REPEAT' }, select: { offeringId: true } })
  expect(repeated).toEqual([{ offeringId: again.offerings[0].id }])
  await page.getByRole('link', { name: t.pages.toRecord }).last().click()
  await expect(page.getByText(`(${t.repeat})`)).toBeVisible()

  // The labels on the pages of the students
  for (const [person, label, newClass] of [
    [passed[0], t.status.PASSED, third],
    [stays, t.status.STAYED, again],
  ] as const) {
    const context = await browser.newContext()
    const own = await context.newPage()
    await logIn(own, person)
    await own.goto('/student/classes')
    await expect(own.getByRole('link', { name: new RegExp(old.name) })).toContainText(label)
    await expect(own.getByRole('link', { name: new RegExp(newClass.name) })).toContainText(t.status.CURRENT)
    await expectNoSidewaysScroll(own)
    await context.close()
  }
})
