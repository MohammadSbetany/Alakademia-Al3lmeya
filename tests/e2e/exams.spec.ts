import { expect, type Page } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertClass, insertCourse, insertQuestion } from './db'
import { expectNoSidewaysScroll, ready } from './lecture-checks'
import { test } from './test'

// An exam as its teacher and admin make it, a request for a makeup exam, and a correction (question-bank-exams task 47).
// The mobile project is 360 × 640

const texts = messages.exams
const labels = messages.examsNew

test.afterAll(() => db.$disconnect())

const inDialog = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true })
/** The "save" of the form that has this field: a page of an exam has several, and one says what it saves */
const save = (page: Page, field: string = labels.duration) =>
  page.locator('form').filter({ has: page.getByLabel(field) }).getByRole('button', { name: new RegExp(`^${messages.ui.save}(:|$)`) })

async function fillPeriod(page: Page, start: [string, string], end: [string, string]) {
  for (const [key, [day, time]] of [['start', start], ['end', end]] as const) {
    await page.getByLabel(`${labels.day}: ${labels[key]}`).fill(day)
    await page.getByLabel(`${labels.time}: ${labels[key]}`).fill(time)
  }
}

test('a teacher picks and writes questions, admin sets the dates, the teacher publishes', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 16, 20)
  const code = `${testInfo.project.name} ${testInfo.repeatEachIndex} ${testInfo.workerIndex}`
  const banked = [`ما أول أركان الإسلام ${code}؟`, `كم صلاة في اليوم ${code}؟`]
  for (const text of banked) await insertQuestion(course.subject, course.teacherId, text)
  const { id } = await db.exam.create({
    data: { offeringId: course.offering, type: 'MIDTERM', percentage: 40, createdAt: new Date() },
  })
  const exam = () => db.exam.findUniqueOrThrow({ where: { id } })

  await logIn(page, course.teacher)
  await page.goto(`/teacher/exams/${id}`)
  // 9.2: the dates of a midterm are only for admin
  await expect(page.getByLabel(`${labels.day}: ${labels.start}`)).toHaveCount(0)
  await page.getByRole('link', { name: labels.addQuestions }).click()
  for (const text of banked) {
    const box = page.getByRole('checkbox', { name: `${labels.choose}: ${text}` })
    await ready(box)
    await box.check()
  }
  await expect(page.getByText('الأسئلة المختارة: 2')).toBeVisible()
  await expectNoSidewaysScroll(page)
  // The bar with this button stays on the screen: nothing may cover it
  await page.getByRole('button', { name: labels.addSelected }).click()
  await expect(page.getByText('تمت إضافة الأسئلة. عددها: 2')).toBeVisible()

  await page.getByRole('link', { name: labels.newQuestion }).click()
  const add = page.getByRole('button', { name: messages.questionBank.action.add, exact: true })
  await ready(add)
  await add.click()
  await page.getByLabel(labels.questionText).fill(`ما قبلة المسلمين ${code}؟`)
  for (const [index, letter] of ['أ', 'ب', 'ج', 'د'].entries()) {
    await page.getByRole('textbox', { name: `الخيار ${letter}` }).fill(['المشرق', 'الكعبة', 'المغرب', 'الشمال'][index])
  }
  await page.getByRole('radio', { name: `${labels.correctAnswer}: ب` }).check()
  await save(page, labels.questionText).dblclick()
  await expect(page.getByText('تمت إضافة الأسئلة. عددها: 1')).toBeVisible()
  expect(await db.examQuestion.count({ where: { examId: id } })).toBe(3)
  expect(await db.question.count({ where: { subjectId: course.subject } })).toBe(3)

  await page.getByRole('link', { name: labels.toExam }).click()
  const duration = page.getByLabel(labels.duration)
  await ready(duration)
  await duration.fill('45')
  // Another change of the page does not take away what is typed and not saved yet
  await page.getByRole('button', { name: `${labels.action.down}: السؤال 1` }).click()
  await expect(page.getByRole('article').first()).toContainText(banked[1])
  await expect(duration).toHaveValue('45')
  await save(page).click()
  await expect(page.getByText(labels.saved)).toBeVisible()

  // Without the dates it cannot be published
  await page.getByRole('button', { name: texts.action.publish }).click()
  await inDialog(page, texts.action.publish).click()
  await expect(page.getByRole('dialog')).toContainText('لا يمكن نشر الامتحان')
  await inDialog(page, messages.ui.cancel).click()

  await page.context().clearCookies()
  await logIn(page, ADMIN)
  await page.goto(`/admin/exams/${id}`)
  await ready(page.getByLabel(labels.duration))
  await fillPeriod(page, [`${course.startYear}-10-01`, '09:00'], [`${course.startYear}-10-01`, '12:00'])
  await save(page).click()
  await expect(page.getByText(labels.saved)).toBeVisible()
  await expectNoSidewaysScroll(page)
  expect((await exam()).startsAt).not.toBeNull()

  await page.context().clearCookies()
  await logIn(page, course.teacher)
  await page.goto(`/teacher/exams/${id}`)
  const publish = page.getByRole('button', { name: texts.action.publish })
  await ready(publish)
  await publish.click()
  await expect(page.getByRole('dialog')).toContainText(course.className)
  await expect(inDialog(page, messages.ui.cancel)).toBeFocused()
  await expectNoSidewaysScroll(page)
  await inDialog(page, texts.action.publish).dblclick()
  await expect(page.getByRole('button', { name: texts.action.unpublish })).toBeVisible()
  expect((await exam()).publishedAt).not.toBeNull()
  expect((await exam()).durationMinutes).toBe(45)
  expect(await db.auditLog.count({ where: { action: 'exam_published', details: { path: ['examId'], equals: id } } })).toBe(1)
})

test('admin accepts a request and gives a makeup exam', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 16, 21)
  const hours = (count: number) => new Date(Date.now() + count * 3_600_000)
  const { id } = await db.exam.create({
    data: { offeringId: course.offering, type: 'MIDTERM', percentage: 40, createdAt: hours(-72) },
  })
  const questionId = await insertQuestion(course.subject, course.teacherId, `سؤال التعويض ${course.subjectName}`)
  await db.examQuestion.create({ data: { examId: id, questionId, version: 1, position: 1, points: 1, addedAt: hours(-72) } })
  // It ended an hour ago, so the time for requests is not over
  await db.exam.update({
    where: { id }, data: { startsAt: hours(-3), endsAt: hours(-1), durationMinutes: 60, publishedAt: hours(-48) },
  })
  const { id: studentId } = await db.user.findFirstOrThrow({ where: { phoneNumber: course.student.phoneNumber, fullName: course.student.fullName } })
  const { id: requestId } = await db.makeupRequest.create({
    data: { examId: id, studentId, reason: 'كنت مريضا يوم الامتحان', createdAt: new Date() },
  })

  await logIn(page, ADMIN)
  await page.goto('/admin/makeup-requests')
  const card = page.getByRole('article', { name: course.student.fullName })
  const accept = card.getByRole('button', { name: `${labels.action.accept}: ${course.student.fullName}` })
  await ready(accept)
  await accept.click()
  const send = card.getByRole('button', { name: labels.action.accept, exact: true })
  // Without the dates: an error, and nothing is saved
  await send.click()
  await expect(card.getByRole('alert').first()).toBeVisible()
  const day = (after: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hebron' }).format(hours(after * 24))
  await fillPeriod(page, [day(1), '09:00'], [day(2), '09:00'])
  await expectNoSidewaysScroll(page)
  await send.dblclick()
  // A makeup exam far before the semester can have a warning, which admin confirms
  const warning = page.getByRole('dialog')
  const accepted = card.getByText(messages.makeups.state.ACCEPTED)
  await expect(warning.or(accepted).first()).toBeVisible()
  if (await warning.isVisible()) await inDialog(page, messages.warning.continue).click()
  await expect(accepted).toBeVisible()
  expect(await db.examMakeup.count({ where: { examId: id, studentId } })).toBe(1)
  expect((await db.makeupRequest.findUniqueOrThrow({ where: { id: requestId } })).decision).toBe('ACCEPTED')
})

test('a correction after the release shows who gets another grade', async ({ page }, testInfo) => {
  const base = await insertClass(testInfo, 15)
  const id = base.readyExam
  const before = await db.answerKey.findFirstOrThrow({ where: { questionId: base.question, number: 1 } })

  await logIn(page, ADMIN)
  await page.goto(`/admin/exams/${id}`)
  const correct = page.getByRole('button', { name: `${texts.action.correct}: السؤال 1` })
  await ready(correct)
  await correct.click()
  // The chosen answer was the second one. Now the first one is correct
  await page.getByRole('radio', { name: `${labels.correctAnswer}: أ` }).check()
  await save(page, labels.questionText).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('ستتغير علامات يراها الطلاب. عدد الطلاب: 1')
  await expect(dialog.getByRole('listitem').filter({ hasText: base.studentName })).toContainText('←')
  await expect(inDialog(page, messages.ui.cancel)).toBeFocused()
  await expectNoSidewaysScroll(page)
  // Back: nothing was saved, and the form keeps the choice
  await inDialog(page, messages.ui.cancel).click()
  await expect(dialog).toBeHidden()
  await expect(save(page, labels.questionText)).toBeFocused()
  await expect(page.getByRole('radio', { name: `${labels.correctAnswer}: أ` })).toBeChecked()
  expect((await db.exam.findUniqueOrThrow({ where: { id } })).correctedAt).toBeNull()

  await save(page, labels.questionText).click()
  await inDialog(page, messages.warning.continue).dblclick()
  await expect(page.getByText(messages.questionBankNew.saved)).toBeVisible()
  expect((await db.exam.findUniqueOrThrow({ where: { id } })).correctedAt).not.toBeNull()
  const after = await db.answerKey.findMany({ where: { questionId: base.question }, orderBy: { number: 'desc' }, take: 1 })
  expect(after[0].correctKey).not.toBe(before.correctKey)
  expect(await db.questionVersion.count({ where: { questionId: base.question } })).toBe(2)
})
