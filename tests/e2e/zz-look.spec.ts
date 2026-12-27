import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { logIn, messages, STUDENT, TEACHER } from './accounts'
import { db, insertClass } from './db'

const OUT = '/private/tmp/claude-501/s/129028838289/scratchpad/look'
test.afterAll(() => db.$disconnect())

test('look', async ({ page, context }, info) => {
  test.setTimeout(180_000)
  const name = info.project.name
  const { own } = await insertClass(info, 7)
  const later = (minutes: number) => new Date(Date.now() + minutes * 60_000)
  const make = async (title: string, from: number, to: number, minutes = 60) => {
    const { id } = await db.exam.create({ data: { offeringId: own.offering, type: 'DEMO', name: title, percentage: 0, createdAt: new Date() } })
    await db.examQuestion.create({ data: { examId: id, questionId: own.question, version: 1, position: 1, points: 2.5, addedAt: new Date() } })
    await db.exam.update({ where: { id }, data: { startsAt: later(from), endsAt: later(to), durationMinutes: minutes, publishedAt: later(-1000) } })
    return id
  }
  const intro = (examId: string, position: number, more: object) => db.examIntroQuestion.create({
    data: { seriesId: randomUUID(), examId, position, type: 'OPEN', text: '', boxes: [], required: true, createdAt: new Date(), ...more },
  })
  const shot = (what: string) => page.screenshot({ path: `${OUT}/${name}-${what}.png`, fullPage: true })
  const wide = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  await logIn(page, STUDENT)
  const open = await make('امتحان الوحدة الأولى', -60, 25)
  await intro(open, 1, { text: 'كم مرة قرأت الكتاب؟' })
  await intro(open, 2, { type: 'CHECKBOXES', text: 'ما الذي راجعته قبل الامتحان؟', boxes: ['الكتاب', 'الملخص', 'تسجيل المحاضرة'] })
  await make('امتحان قديم', -600, -500)
  const soon = await make('امتحان قريب', 0.35, 100)

  await page.goto(`/exams/${soon}`)
  const start = page.getByRole('button', { name: messages.examTaking.start })
  await expect(start).toHaveCount(0)
  await shot('1-early')
  const due = (await db.exam.findUniqueOrThrow({ where: { id: soon } })).startsAt!.getTime()
  await expect(start).toBeEnabled({ timeout: 40_000 })
  await expect(start).not.toHaveAttribute('aria-busy', 'true')
  console.log(name, 'button after the start, ms:', Date.now() - due)

  await page.goto('/student/dashboard'); await wide(); await shot('2-dashboard')
  await page.goto('/student/exams'); await wide(); await shot('3-list')
  await page.goto(`/exams/${open}`); await wide(); await shot('4-exam')
  await start.click()
  await page.getByRole('button', { name: messages.examIntroAnswers.continue }).click()
  await wide(); await shot('5-intro-errors')
  await page.getByRole('textbox').fill('مرتين')
  await page.getByLabel('الملخص').check()
  // Admin changes a question while the student writes
  await db.examIntroQuestion.updateMany({ where: { examId: open, position: 2 }, data: { retiredAt: new Date() } })
  await intro(open, 3, { text: 'سؤال جديد', required: false })
  await page.getByRole('button', { name: messages.examIntroAnswers.continue }).click()
  await shot('6-dialog')
  await page.getByRole('dialog').getByRole('button', { name: messages.examTaking.start }).click()
  await expect(page.getByText(messages.academics.staleData)).toBeVisible()
  await expect(page.getByText('سؤال جديد')).toBeVisible()
  await expect(page.getByRole('textbox').first()).toHaveValue('مرتين')
  await shot('7-changed')
  await page.getByRole('button', { name: messages.examIntroAnswers.continue }).click()
  await page.getByRole('dialog').getByRole('button', { name: messages.examTaking.start }).click()
  await expect(page).toHaveURL(`/exams/${open}/attempt`)
  await expect(page.getByRole('radio').first()).toBeVisible()
  expect(await db.examAttempt.count({ where: { examId: open } })).toBe(1)
  await page.goBack()
  await expect(page.getByRole('link', { name: messages.examTaking.resume }).first()).toBeVisible()
  await shot('8-running')

  // The makeup request
  await page.goto(`/exams/${soon}`)
  await page.getByRole('button', { name: messages.makeups.action.request }).click()
  await page.getByRole('textbox').fill('كنت مريضًا')
  await wide(); await shot('9-request')
  await page.getByRole('button', { name: messages.makeupRequestNew.send }).click()
  await expect(page.getByText(messages.makeups.state.WAITING)).toBeVisible()
  await shot('10-requested')

  // The result
  const old = await make('امتحان النتيجة', -120, -3)
  for (const position of [2, 3]) {
    const text = position === 2 ? 'سؤال طويل عن أحكام الطهارة وشروطها وما يتعلق بها من مسائل' : 'سؤال قصير'
    const { id: question } = await db.question.findUniqueOrThrow({ where: { id: own.question } })
    const base = await db.question.findUniqueOrThrow({ where: { id: question } })
    const version = await db.questionVersion.findFirstOrThrow({ where: { questionId: question }, include: { answerKey: true } })
    const id = randomUUID(), { answerKey, ...content } = version
    const key = randomUUID()
    await db.$transaction([
      db.question.create({ data: { ...base, id, exactKey: key, similarKey: key } }),
      db.questionVersion.create({ data: { ...content, questionId: id, text, exactKey: key, similarKey: key } }),
      db.answerKey.create({ data: { questionId: id, number: 1, correctKey: answerKey!.correctKey, difficulty: answerKey!.difficulty } }),
    ])
    await db.examQuestion.create({ data: { examId: old, questionId: id, version: 1, position, points: 1.5, addedAt: new Date() } })
  }
  const all = await db.examQuestion.findMany({ where: { examId: old }, orderBy: { position: 'asc' } })
  const studentId = own.student
  const { id: enrollmentId } = await db.enrollment.findFirstOrThrow({ where: { studentId, offeringId: own.offering } })
  const { id: attemptId } = await db.examAttempt.create({
    data: { examId: old, studentId, enrollmentId, startedAt: later(-100), endsSetAt: later(-100), endsAt: later(-40), questionOrder: all.map((q) => q.id) },
  })
  const { optionKeys, answerKey } = await db.questionVersion.findFirstOrThrow({ where: { questionId: own.question }, include: { answerKey: true } })
  const wrong = optionKeys.find((key) => key !== answerKey!.correctKey)!
  for (const [i, optionKey] of [answerKey!.correctKey, wrong].entries()) {
    await db.examAnswer.create({ data: { attemptId, examId: old, questionId: all[i].id, optionKey, page: 1, place: i + 1, savedAt: later(-90) } })
  }
  await page.goto(`/exams/${old}`)
  await expect(page.getByText('نقاطك: 2.5 من 5.5')).toBeVisible()
  await wide(); await shot('12-result')

  await context.clearCookies()
  await logIn(page, TEACHER)
  await page.goto(`/exams/${open}`)
  await expect(page).toHaveURL(`/teacher/exams/${open}`)
  await expect(page.getByRole('link', { name: messages.examLink.share })).toBeVisible()
  await wide(); await shot('11-staff')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: messages.examLink.copy }).click()
  await expect(page.getByText(messages.examLink.copied)).toBeVisible()
  console.log(await page.evaluate(() => navigator.clipboard.readText()))
})
