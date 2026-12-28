import { expect } from '@playwright/test'
import { fillText } from '../../src/lib/i18n'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertAccount, newPerson, projectNumber } from './db'
import { expectNoSidewaysScroll, ready } from './lecture-checks'
import { test } from './test'

// Spec 2, task 53: the admin makes a year, subjects, a class and assigns a teacher. The mobile project is 360 × 640

const t = messages.academics

test.afterAll(() => db.$disconnect())

test('admin creates a year, subjects and a class with a warning, and assigns a teacher', async ({ page }, testInfo) => {
  const code = `${projectNumber(testInfo) + 1}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  // Years 2010 to 2015 belong to this file
  const start = 2010 + projectNumber(testInfo) * 2 + testInfo.repeatEachIndex * 4
  const subjects = [1, 2, 3, 4].map((n) => `فقه ${code}-${n}`)
  const teacher = newPerson(testInfo, 12, 1, 'TEACHER')
  const teacherId = await insertAccount(teacher, 'TEACHER')
  await logIn(page, ADMIN)

  // The year. The semesters follow its start and end until admin changes them
  await page.goto('/admin/academic-years')
  const createYear = page.getByRole('button', { name: t.pages.createYear })
  await ready(createYear)
  const group = (name: string) => page.getByRole('group', { name, exact: true })
  await group(t.pages.year).getByLabel(t.new.startDate).fill(`${start}-09-01`)
  await group(t.pages.year).getByLabel(t.new.endDate).fill(`${start + 1}-06-30`)
  await group(t.semester.FIRST).getByLabel(t.new.endDate).fill(`${start + 1}-01-15`)
  await group(t.semester.SECOND).getByLabel(t.new.startDate).fill(`${start + 1}-02-01`)
  await createYear.click()
  await expect(page).toHaveURL(/\/admin\/academic-years\/[\w-]+$/)
  const yearName = `${start}-${start + 1}`
  await expect(page.getByRole('heading', { level: 1 })).toContainText(yearName)
  const yearId = page.url().split('/').pop()!

  // The subjects. A name that is used is refused and stays in the field
  await page.goto('/admin/subjects')
  const add = page.getByRole('button', { name: t.new.addSubject })
  await ready(add)
  const field = page.getByLabel(t.pages.subjectName)
  for (const name of subjects) {
    await field.fill(name)
    await add.click()
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible()
    await expect(field).toHaveValue('')
  }
  // After the change of a name, saved or not, the focus is back on its button and not at the top of the page
  const rename = page.getByRole('button', { name: `${t.pages.rename}: ${subjects[3]}` })
  const editing = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: messages.ui.save }) })
  await rename.click()
  await editing.getByRole('button', { name: messages.ui.cancel }).click()
  await expect(rename).toBeFocused()
  await rename.click()
  await editing.getByRole('button', { name: messages.ui.save }).click()
  await expect(rename).toBeFocused()

  await field.fill(subjects[0])
  await add.click()
  await expect(page.getByText(t.subjectNameTaken)).toBeVisible()
  await expect(field).toHaveValue(subjects[0])

  // The class, with 4 subjects in the first semester: W2
  await page.goto('/admin/classes/create')
  const save = page.getByRole('button', { name: t.pages.createClass })
  await ready(save)
  const className = `صف الإنشاء ${code}`
  await page.getByLabel(t.pages.className).fill(className)
  await page.getByLabel(t.pages.year).selectOption(yearId)
  await page.getByLabel(t.pages.studyYear).selectOption('1')
  const addToFirst = page.getByRole('button', { name: fillText(t.pages.addToSemester, { semester: t.semester.FIRST }) })
  for (const [index, name] of subjects.entries()) {
    await addToFirst.click()
    await page.getByLabel(t.pages.subject, { exact: false }).nth(index).selectOption({ label: name })
  }
  await save.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: messages.warning.title })).toBeVisible()
  await expect(dialog).toContainText(fillText(messages.warning.W2, { count: 4, semester: t.semester.FIRST }))
  await expectNoSidewaysScroll(page)
  await dialog.getByRole('button', { name: messages.ui.cancel }).click()
  await expect(dialog).toBeHidden()
  await expect(save).toBeFocused()
  // Nothing was saved and the form keeps what was entered
  expect(await db.class.count({ where: { name: className } })).toBe(0)
  await expect(page.getByLabel(t.pages.className)).toHaveValue(className)
  await expect(page.getByLabel(t.pages.subject, { exact: false })).toHaveCount(subjects.length)

  await save.click()
  // A second click on the busy button must not send again
  await dialog.getByRole('button', { name: messages.warning.continue }).dblclick()
  await expect(page).toHaveURL(/\/admin\/classes\/(?!create)[\w-]+$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(className)
  await expect(page.getByRole('link', { name: t.pages.offeringPage })).toHaveCount(subjects.length)
  expect(await db.class.count({ where: { name: className } })).toBe(1)
  await expectNoSidewaysScroll(page)

  // The teacher of one subject
  const offering = await db.offering.findFirstOrThrow({ where: { academicYearId: yearId, subject: { name: subjects[1] } } })
  await page.goto(`/admin/offerings/${offering.id}`)
  const assign = page.getByRole('button', { name: t.new.assignTeacher })
  await ready(assign)
  await assign.click()
  await expect(page.getByText(messages.ui.fieldRequired)).toBeVisible()
  await page.getByLabel(t.pages.teacherSearch).fill(teacher.fullName)
  await page.getByRole('button', { name: t.pages.search }).click()
  await expect(page.getByRole('button', { name: t.pages.showAll })).toBeVisible()
  const choice = page.getByRole('radio', { name: new RegExp(teacher.fullName) })
  await choice.check()
  await assign.click()
  await expect(page.getByRole('button', { name: `${t.pages.removeTeacher}: ${teacher.fullName}` })).toBeVisible()
  expect(await db.teacherAssignment.count({ where: { offeringId: offering.id, teacherId, endedOn: null } })).toBe(1)
  await expectNoSidewaysScroll(page)

  // Another class with one of these subjects shares nothing by itself, and says that it could (5.6, 5.7)
  const isNew = page.getByRole('radio', { name: t.new.newOffering })
  const shared = page.getByRole('radio', { name: new RegExp(`${t.new.existingOffering}.*${className}`) })
  const expectNew = async () => {
    await expect(isNew).toBeChecked()
    await expect(shared).not.toBeChecked()
    await expect(page.getByText(t.new.sharedOfferingNote)).toBeVisible()
    await expectNoSidewaysScroll(page)
  }
  await page.goto('/admin/classes/create')
  await ready(save)
  await page.getByLabel(t.pages.year).selectOption(yearId)
  await addToFirst.click()
  await page.getByRole('combobox', { name: t.pages.subject }).selectOption({ label: subjects[1] })
  await expectNew()

  const other = await db.class.create({ data: { name: `صف آخر ${code}`, academicYearId: yearId, studyYear: 1 } })
  await page.goto(`/admin/classes/${other.id}/subjects/add?semester=FIRST&subject=${offering.subjectId}`)
  await ready(page.getByRole('button', { name: t.new.addSubject }))
  await expectNew()
  await page.getByRole('button', { name: t.new.addSubject }).click()
  // W4: the semester of this year is over
  await page.getByRole('dialog').getByRole('button', { name: messages.warning.continue }).click()
  const offeringsOf = () => db.classSubject.findMany({ where: { classId: other.id }, select: { offeringId: true } })
  await expect.poll(offeringsOf).toHaveLength(1)
  expect(await offeringsOf()).not.toEqual([{ offeringId: offering.id }])
})

test('admin deletes an empty class, subject and year, and has no button for anything else (22)', async ({ page }, testInfo) => {
  // Years 2000 to 2008 belong to this test
  const start = 2000 + projectNumber(testInfo) * 2 + testInfo.repeatEachIndex * 4
  const code = `${projectNumber(testInfo) + 1}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  const day = (text: string) => new Date(`${text}T00:00:00Z`)
  const { id: yearId } = await db.academicYear.create({
    data: {
      startDate: day(`${start}-09-01`), endDate: day(`${start + 1}-06-30`), semester1Start: day(`${start}-09-01`),
      semester1End: day(`${start + 1}-01-15`), semester2Start: day(`${start + 1}-02-01`), semester2End: day(`${start + 1}-06-30`),
    },
  })
  const name = `خطأ ${code}`
  const { id: classId } = await db.class.create({ data: { name, academicYearId: yearId, studyYear: 1 } })
  const { id: subjectId } = await db.subject.create({ data: { name } })
  await logIn(page, ADMIN)

  /** Asks for the deletion, looks at the dialog, and confirms it */
  const remove = async (kind: 'class' | 'subject' | 'year', shown: string) => {
    const { action, title, text } = t.delete[kind]
    const button = page.getByRole('button', { name: new RegExp(`^${action}: .*${shown}`) })
    await ready(button)
    await button.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading')).toContainText(title.split('«')[0])
    await expect(dialog.getByRole('heading')).toContainText(shown)
    await expect(dialog).toContainText(text)
    await expectNoSidewaysScroll(page)
    await dialog.getByRole('button', { name: action }).click()
  }

  // The year has a class, so it has no button yet
  await page.goto(`/admin/academic-years/${yearId}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${start}`)
  await expect(page.getByRole('button', { name: new RegExp(t.delete.year.action) })).toHaveCount(0)

  await page.goto(`/admin/classes/${classId}/edit`)
  await remove('class', name)
  await expect(page).toHaveURL('/admin/classes')
  expect(await db.class.count({ where: { id: classId } })).toBe(0)

  await page.goto(`/admin/academic-years/${yearId}`)
  await remove('year', `${start}-${start + 1}`)
  await expect(page).toHaveURL('/admin/academic-years')
  expect(await db.academicYear.count({ where: { id: yearId } })).toBe(0)

  await page.goto('/admin/subjects')
  await remove('subject', name)
  await expect(page.getByRole('heading', { name, level: 2, exact: true })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // The focus is not lost at the top of the page
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
  expect(await db.subject.count({ where: { id: subjectId } })).toBe(0)
})
