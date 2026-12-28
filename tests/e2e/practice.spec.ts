import { expect, type Page } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertCourse, insertExam, insertQuestion } from './db'
import { expectNoSidewaysScroll, ready, refreshed } from './lecture-checks'
import { watchResponses } from './secrets'
import { test } from './test'

// One practice exam from the start to the report that admin closes (practice-exams task 16). The mobile project is
// 360 × 640

const t = messages.practice
const n = messages.practiceNew
const exam = messages.examTaking
const reports = messages.questionReports

test.afterAll(() => db.$disconnect())

const inDialog = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true })
const logOut = async (page: Page) => {
  await page.getByRole('button', { name: messages.navigation.logout }).click()
  await expect(page).toHaveURL('/login')
}

test('practice with a lost connection, the result, a report, and no way back', async ({ page, context }, testInfo) => {
  const course = await insertCourse(testInfo, 17, 10)
  const texts = Array.from({ length: 5 }, (_, i) => `سؤال للتدريب ${i + 1} ${course.subjectName}`)
  const ids: string[] = []
  for (const text of texts) ids.push(await insertQuestion(course.subject, course.teacherId, text))
  // One of them is in an exam that is coming. Nothing may tell the student
  const examName = `امتحان قادم ${course.subjectName}`
  const later = (hours: number) => new Date(Date.now() + hours * 3_600_000)
  const { id: examId } = await db.exam.create({
    data: { offeringId: course.offering, type: 'ADDITIONAL', name: examName, percentage: 10, createdAt: new Date() },
  })
  await db.examQuestion.create({ data: { examId, questionId: ids[0], version: 1, position: 1, points: 1, addedAt: new Date() } })
  await db.exam.update({ where: { id: examId }, data: { startsAt: later(48), endsAt: later(50), durationMinutes: 60, publishedAt: new Date() } })

  await logIn(page, course.student)
  const sent: Promise<string>[] = []
  page.on('response', (response) => {
    // As UTF-8: text() reads an RSC answer as another encoding. A redirect and a dropped answer have no body
    if (!response.url().includes('/_next/static/')) sent.push(response.body().then(String, () => ''))
  })
  const responses = watchResponses(page)

  await page.goto('/student/practice')
  const fresh = page.getByRole('button', { name: `${t.action.new}: ${course.subjectName}` })
  await ready(fresh)
  await fresh.click()
  await expectNoSidewaysScroll(page)
  await page.getByLabel(n.count).fill('٥')
  await inDialog(page, t.action.create).dblclick()
  await expect(page).toHaveURL(/\/student\/practice\/[0-9a-f-]{36}$/)
  const address = new URL(page.url()).pathname
  expect(await db.practiceExam.count({ where: { subjectId: course.subject } })).toBe(1)

  const radio = page.getByRole('radio').first()
  await ready(radio)
  await radio.check()
  await expect(page.locator('[data-save-state]')).toHaveText(`✓ ${exam.saved}`)
  await expectNoSidewaysScroll(page)

  await context.setOffline(true)
  await page.getByRole('button', { name: exam.next, exact: true }).click()
  await page.getByRole('radio').nth(1).check()
  await expect(page.locator('[data-save-state]')).toHaveText(messages.questionBank.connectionLost)
  await page.getByRole('button', { name: exam.submit }).click()
  await inDialog(page, exam.submit).click()
  await expect(page.getByRole('dialog').getByText(exam.submitFailed)).toBeVisible({ timeout: 20_000 })
  await expectNoSidewaysScroll(page)
  await context.setOffline(false)

  // 7.5 and 7.6: nothing that the server sent until now says which answer is right, or names an exam
  for (const path of [address, '/student/practice']) {
    for (const headers of [{}, { RSC: '1' }] as Record<string, string>[]) {
      sent.push(page.request.get(path, { headers }).then((response) => response.text()))
    }
  }
  const before = (await Promise.all(sent)).join('\n')
  expect(before).toContain(texts[0])
  for (const word of ['correctKey', 'correctOne', exam.correctOne, 'difficulty', examName, examId, ...ids]) {
    expect(before.includes(word), `"${word}" before the submission`).toBe(false)
  }

  await inDialog(page, exam.submit).dblclick()
  await expect(page).toHaveURL(`${address}/result`)
  await expect(page.getByText(/نتيجتك: [0-5] من 5/)).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(5)
  await expect(page.getByText(exam.correctOne)).toHaveCount(5)
  await expectNoSidewaysScroll(page)
  // Both choices arrived, also the one without a connection
  const practice = await db.practiceExam.findFirstOrThrow({ where: { subjectId: course.subject }, include: { questions: true } })
  expect(practice.questions.filter((question) => question.optionKey !== null)).toHaveLength(2)

  // Back after the submission: the result again, and no way to answer
  const fromServer = refreshed(page)
  await page.goBack()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await fromServer
  await page.goto(address)
  await expect(page).toHaveURL(`${address}/result`)

  const report = page.getByRole('button', { name: new RegExp(`^${reports.action.report}: `) }).first()
  await ready(report)
  await report.click()
  const send = page.getByRole('button', { name: n.send })
  await send.click()
  await expect(page.getByText(reports.textRequired)).toBeVisible()
  const words = `الإجابة المكتوبة خطأ ${course.subjectName}`
  await page.getByLabel(reports.ask).fill(words)
  await context.setOffline(true)
  await send.click()
  await expect(page.getByText(messages.questionBank.connectionLost)).toBeVisible()
  await expect(page.getByLabel(reports.ask)).toHaveValue(words)
  await context.setOffline(false)
  await send.dblclick()
  await expect(page.getByText(reports.sent)).toBeVisible()
  expect(await db.questionReport.count({ where: { text: words } })).toBe(1)
  await responses.check([course.student.idNumber])

  // 7.10: nothing of it after the logout
  await logOut(page)
  for (let i = 0; i < 4; i++) {
    await page.goBack({ waitUntil: 'commit' }).catch(() => null)
    await page.waitForTimeout(300)
    for (const text of texts) expect(await page.content()).not.toContain(text)
  }
  await page.goto(`${address}/result`)
  await expect(page).toHaveURL('/login')

  await logIn(page, ADMIN)
  await page.goto('/admin/question-reports')
  const entry = page.getByRole('article').filter({ hasText: words })
  const close = entry.getByRole('button', { name: reports.action.close })
  await ready(close)
  await expectNoSidewaysScroll(page)
  await close.click()
  await inDialog(page, reports.action.close).click()
  await expect(entry).toHaveCount(0)
  expect((await db.questionReport.findFirstOrThrow({ where: { text: words } })).closedAt).not.toBeNull()
})

test('practice closes while an exam of the subject is open, also for a page that is open already', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 17, 11)
  for (let i = 1; i <= 5; i++) await insertQuestion(course.subject, course.teacherId, `سؤال ${i} ${course.subjectName}`)

  await logIn(page, course.student)
  await page.goto('/student/practice')
  const fresh = page.getByRole('button', { name: `${t.action.new}: ${course.subjectName}` })
  await ready(fresh)
  await fresh.click()
  await page.getByLabel(n.count).fill('5')
  await inDialog(page, t.action.create).click()
  await expect(page.getByRole('radio').first()).toBeVisible()
  const address = new URL(page.url()).pathname
  await ready(page.getByRole('radio').first())

  // The exam opens while the page is on the screen
  const now = (minutes: number) => new Date(Date.now() + minutes * 60_000)
  const { id } = await db.exam.create({ data: { offeringId: course.offering, type: 'FINAL', percentage: 40, createdAt: now(-60) } })
  await db.exam.update({ where: { id }, data: { startsAt: now(-1), endsAt: now(60), durationMinutes: 30, publishedAt: now(-10) } })

  const fromServer = refreshed(page)
  await page.getByRole('radio').first().check()
  const closed = page.getByRole('alert').filter({ hasText: `لديك امتحان مفتوح في هذه المادة` })
  await expect(closed).toBeFocused()
  // Also after the page of the server came, which has no question any more
  await fromServer
  await expect(page.getByRole('button', { name: exam.submit })).toHaveCount(0)
  await page.waitForTimeout(500)
  await expect(closed).toBeFocused()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expectNoSidewaysScroll(page)
  for (const path of [address, '/student/practice']) {
    for (const headers of [{}, { RSC: '1' }] as Record<string, string>[]) {
      const body = await (await page.request.get(path, { headers })).text()
      expect(body).not.toContain(`سؤال 1 ${course.subjectName}`)
    }
  }
  await page.goto('/student/practice')
  await expect(fresh).toHaveCount(0)
  expect(await db.practiceQuestion.count({ where: { practiceExam: { subjectId: course.subject }, optionKey: { not: null } } })).toBe(0)
})

test('the result of a released exam has the same report, and admin sees from which exam it came (5.8, 6.9)', async ({ page }, testInfo) => {
  const course = await insertCourse(testInfo, 17, 12)
  const texts = [1, 2].map((i) => `سؤال امتحان ${i} ${course.subjectName}`)
  // A demo exam is released at its end
  const id = await insertExam({
    offering: course.offering, subject: course.subject, addedBy: course.teacherId, name: `امتحان ${course.subjectName}`, texts,
    startsIn: -7200, endsIn: -600,
  })
  await logIn(page, course.student)
  // Only who took the exam reports a question
  await page.goto(`/exams/${id}`)
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(page.getByRole('button', { name: new RegExp(`^${reports.action.report}: `) })).toHaveCount(0)
  const { id: studentId } = await db.user.findFirstOrThrow({ where: { fullName: course.student.fullName } })
  const { id: enrollmentId } = await db.enrollment.findFirstOrThrow({ where: { offeringId: course.offering, studentId } })
  const { startsAt } = await db.exam.findUniqueOrThrow({ where: { id } })
  const inExam = await db.examQuestion.findMany({ where: { examId: id }, orderBy: { position: 'asc' } })
  await db.examAttempt.create({
    data: {
      examId: id, studentId, enrollmentId, startedAt: startsAt!, endsSetAt: startsAt!, endsAt: new Date(startsAt!.getTime() + 60_000),
      questionOrder: inExam.map((question) => question.id),
    },
  })
  await page.reload()
  const second = page.getByRole('article').filter({ hasText: texts[1] })
  const report = second.getByRole('button', { name: new RegExp(`^${reports.action.report}: `) })
  await ready(report)
  await expect(page.getByRole('article')).toHaveCount(2)
  await expectNoSidewaysScroll(page)
  await report.click()
  const words = `خطأ في الامتحان ${course.subjectName}`
  await second.getByLabel(reports.ask).fill(words)
  await expectNoSidewaysScroll(page)
  await second.getByRole('button', { name: n.send }).dblclick()
  await expect(second.getByText(reports.sent)).toBeVisible()
  await page.reload()
  await expect(second.getByText(reports.done)).toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(`^${reports.action.report}: `) })).toHaveCount(1)
  expect(await db.questionReport.findMany({ where: { text: words }, select: { examId: true } })).toEqual([{ examId: id }])

  await logOut(page)
  await logIn(page, ADMIN)
  await page.goto('/admin/question-reports')
  const entry = page.getByRole('article').filter({ hasText: words })
  await expect(entry.getByText(n.fromExam)).toBeVisible()
  await expectNoSidewaysScroll(page)
  await entry.getByRole('link', { name: new RegExp(`^${n.toExam}`) }).click()
  await expect(page).toHaveURL(`/admin/exams/${id}`)
})
