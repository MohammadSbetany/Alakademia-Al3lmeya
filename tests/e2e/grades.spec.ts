import { expect, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test'
import { fillText } from '../../src/lib/i18n'
import { ADMIN, logIn, messages, type Account } from './accounts'
import {
  currentYear, db, insertAccount, insertMember, insertQuestion, insertStructureClass, newPerson, projectNumber, pastOrFutureYear,
} from './db'
import { expectNoSidewaysScroll, ready } from './lecture-checks'
import { test } from './test'

// Spec 8, task 38: the grades from the first entered grade to the move to the next year. The mobile project is 360 × 640

const t = messages.grades
const recitation = messages.semesterRecitation
const types = messages.exams.type
const semesters = messages.academics.semester
const SEPARATOR = messages.ui.listSeparator

test.afterAll(() => db.$disconnect())

// ---- The data ----

type Person = Account & { id: string; enrollments: string[] }
type Exam = { id: string; name: string }

type Options = {
  students?: number
  /** A semester for each subject of the class */
  subjects?: ('FIRST' | 'SECOND')[]
  /** Another year than the own one of this test */
  year?: number
}

/** A class of a past year with a teacher and students. `number` is different in each test of this file (below 10) */
async function school(testInfo: TestInfo, number: number, { students = 4, subjects = ['FIRST'], year: start }: Options = {}) {
  const viewport = projectNumber(testInfo)
  // Its own year, so its pass mark touches no other test
  const own = viewport < 2 ? 1960 + testInfo.repeatEachIndex * 20 + number * 2 + viewport : 1959 - testInfo.repeatEachIndex * 10 - number
  const year = await pastOrFutureYear(start ?? own)
  await db.academicYear.update({ where: { id: year.id }, data: { passMark: 60 } })
  const code = `${number}${viewport}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  const klass = await insertStructureClass(
    year.id, `صف علامات ${code}`, 1, subjects.map((semester, i) => ({ name: `مادة علامات ${code}-${i + 1}`, semester }))
  )
  const teacher = newPerson(testInfo, 20, number * 10, 'TEACHER')
  const teacherId = await insertAccount(teacher, 'TEACHER')
  for (const { id: offeringId } of klass.offerings) {
    await db.teacherAssignment.create({
      data: { offeringId, teacherId, startedById: teacherId, startedOn: year.startDate },
    })
  }
  const people: Person[] = []
  for (let i = 1; i <= students; i++) {
    const person = { ...newPerson(testInfo, 20, number * 10 + i), fullName: `طالب علامات ${code} ${i}` }
    const id = await insertAccount(person)
    const membershipId = await insertMember(id, klass.id, klass.offerings.map((o) => o.id), year.startDate.toISOString().slice(0, 10))
    const rows = await db.enrollment.findMany({ where: { membershipId } })
    people.push({ ...person, id, enrollments: klass.offerings.map((o) => rows.find((row) => row.offeringId === o.id)!.id) })
  }
  const adminId = (await db.user.findFirstOrThrow({ where: { phoneNumber: ADMIN.phoneNumber } })).id
  return { code, year, klass, teacher, teacherId, adminId, students: people, offering: klass.offerings[0] }
}

type School = Awaited<ReturnType<typeof school>>

const HOUR = 3_600_000

/** A published exam with 4 questions of 1 point. It ended long ago, or with `open` its results are not out */
async function insertGradedExam(
  w: School, type: 'MIDTERM' | 'FINAL' | 'ADDITIONAL', percentage: number, { subject = 0, open = false } = {}
): Promise<Exam> {
  const { id: offeringId, subjectId } = w.klass.offerings[subject]
  const name = type === 'ADDITIONAL' ? `امتحان زائد ${w.code}` : null
  const start = new Date(w.year.startDate.getTime() + 40 * 24 * HOUR)
  const before = new Date(start.getTime() - HOUR)
  const { id } = await db.exam.create({ data: { offeringId, type, name, percentage, createdAt: before } })
  for (let i = 1; i <= 4; i++) {
    const questionId = await insertQuestion(subjectId, w.teacherId, `سؤال ${type} ${i} ${w.code} ${subject}`)
    await db.examQuestion.create({ data: { examId: id, questionId, version: 1, position: i, points: 1, addedAt: before } })
  }
  await db.exam.update({
    where: { id },
    data: {
      startsAt: start, endsAt: open ? new Date('2091-01-01T00:00:00Z') : new Date(start.getTime() + 2 * HOUR),
      durationMinutes: 60, publishedAt: before,
    },
  })
  return { id, name: name ?? types[type] }
}

/** The student took the exam and has `correct` of its 4 questions */
async function sit(exam: Exam, student: Person, correct: number, subject = 0) {
  const { startsAt } = await db.exam.findUniqueOrThrow({ where: { id: exam.id } })
  const questions = await db.examQuestion.findMany({
    where: { examId: exam.id }, orderBy: { position: 'asc' }, include: { questionVersion: { include: { answerKey: true } } },
  })
  const endsAt = new Date(startsAt!.getTime() + HOUR)
  const { id: attemptId } = await db.examAttempt.create({
    data: {
      examId: exam.id, studentId: student.id, enrollmentId: student.enrollments[subject], startedAt: startsAt!, endsAt,
      endsSetAt: startsAt!, questionOrder: questions.map((q) => q.id),
    },
  })
  await db.examAnswer.createMany({
    data: questions.map((q, i) => {
      const { correctKey } = q.questionVersion.answerKey!
      return {
        attemptId, questionId: q.id, examId: exam.id, optionKey: i < correct ? correctKey : (correctKey % 4) + 1,
        page: 1, place: i + 1, savedAt: startsAt!,
      }
    }),
  })
}

/** An activities grade (`exam` null) or an admin grade, as the operations save it */
async function enter(w: School, student: Person, exam: Exam | null, value: number, outOf: number, subject = 0) {
  const enrollmentId = student.enrollments[subject]
  const offeringId = w.klass.offerings[subject].id
  const examId = exam?.id ?? null
  const number = 1 + (await db.enteredGrade.count({ where: { enrollmentId, examId } }))
  await db.enteredGrade.create({
    data: { enrollmentId, offeringId, examId, number, value, outOf, savedById: w.adminId, savedAt: new Date() },
  })
}

/** The newest activities grade (`exam` null) or admin grade, as text. Null: none */
async function entered(student: Person, exam: Exam | null = null, subject = 0) {
  const row = await db.enteredGrade.findFirst({
    where: { enrollmentId: student.enrollments[subject], examId: exam?.id ?? null }, orderBy: { number: 'desc' },
  })
  return row?.value === null || row === null ? null : String(row.value)
}

/** How many of the students have a grade that is released now */
const releasedOf = (students: Person[]) =>
  db.gradeRelease.count({ where: { enrollmentId: { in: students.flatMap((s) => s.enrollments) }, endedAt: null } })

// ---- The pages ----

const bar = (page: Page) => page.locator('[data-save-bar]')
const dialog = (page: Page) => page.getByRole('dialog')
const warning = (page: Page) => page.getByRole('dialog', { name: messages.warning.title })
const cancel = (page: Page) => dialog(page).getByRole('button', { name: messages.ui.cancel })
const goOn = (page: Page) => warning(page).getByRole('button', { name: messages.warning.continue })
const texts = (value: string, params: Record<string, string | number>) => fillText(value, params)

/** No sideways scrolling, and every button, fold and link of the content is at least 44 px high */
async function expectUsable(page: Page) {
  await expectNoSidewaysScroll(page)
  const small = await page.locator('main button, main summary, main a, dialog[open] button').evaluateAll((nodes) =>
    nodes
      .map((node) => ({ node, height: node.getBoundingClientRect().height }))
      .filter(({ node, height }) => node.getClientRects().length > 0 && height < 43.5)
      .map(({ node, height }) => `${Math.round(height)}px ${node.outerHTML.slice(0, 120)}`)
  )
  expect(small, 'targets below 44 px').toEqual([])
}

/** "Back" in the warnings returns to the dialog that asked, with what was typed. A second one closes it */
async function backFromWarning(page: Page, asked: () => Promise<void> = async () => {}) {
  await cancel(page).click()
  await expect(warning(page)).toHaveCount(0)
  await expect(dialog(page)).toHaveCount(1)
  await asked()
  await cancel(page).click()
  await expect(dialog(page)).toHaveCount(0)
}

/** After a dialog the keyboard is still somewhere in the page, not back at its start */
async function expectKeptFocus(page: Page) {
  await expect(dialog(page)).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.tagName ?? 'BODY'), { message: 'the keyboard focus' })
    .not.toBe('BODY')
}

async function open(page: Page, path: string, control?: Locator) {
  await page.goto(path)
  await ready(control ?? page.locator('main button').first())
}

async function as(browser: Browser, who: Account) {
  const context = await browser.newContext()
  const page = await context.newPage()
  await logIn(page, who)
  return page
}

const releasePath = (w: School) => `/admin/grades/release?year=${w.year.id}&class=${w.klass.id}`
const releaseButton = (page: Page) => page.getByRole('button', { name: t.release, exact: true })
const card = (page: Page, subject: string) => page.locator('main li').filter({ has: page.getByText(subject, { exact: true }) }).first()

/** Releases every ready student of every subject of the class, through the page of admin */
async function releaseAll(page: Page, w: School) {
  await open(page, releasePath(w), releaseButton(page))
  for (const { name } of w.klass.offerings) await card(page, name).getByRole('checkbox').first().check()
  await releaseButton(page).click()
  await dialog(page).getByRole('button', { name: t.release, exact: true }).click()
  // With or without warnings
  await expect(warning(page).or(page.getByText(t.releaseDone))).toBeVisible()
  if (await warning(page).isVisible()) await goOn(page).click()
  await expect(page.getByText(t.releaseDone)).toBeVisible()
}

/**
 * Chromium reads an answer of the router (text/x-component has no charset) as Windows-1252, so Arabic in it looks
 * different, also through `response.body()`. See academic-pages.spec.ts
 */
const spellings = (value: string) => {
  const bytes = Buffer.from(value, 'utf8')
  return [value, bytes.toString('latin1'), new TextDecoder('windows-1252').decode(bytes)]
}
const holds = (body: string, value: string) => spellings(value).some((x) => body.includes(x))

/** Every answer of the site to this page */
function recordAnswers(page: Page) {
  const answers: { router: boolean; body: Promise<string> }[] = []
  page.on('response', (response) => {
    if (response.url().includes('/_next/static/')) return
    const router = (response.headers()['content-type'] ?? '').includes('text/x-component')
    answers.push({ router, body: response.body().then((body) => body.toString('utf8'), () => '') })
  })
  return async () => Promise.all(answers.map(async ({ router, body }) => ({ router, text: await body })))
}

/**
 * The student opens "علاماتي" by the link of the dashboard and then loads it, and gets every one of `shown`
 * and none of `hidden`, neither in the HTML nor in the data of the router
 */
async function expectStudentSees(browser: Browser, student: Account, shown: string[], hidden: string[]) {
  const page = await as(browser, student)
  const answers = recordAnswers(page)
  const link = page.locator('main a[href="/student/grades"]')
  await ready(link)
  await link.click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.title)
  for (const text of shown) await expect(page.getByText(text).first()).toBeVisible()
  const routed = (await answers()).filter((a) => a.router)
  for (const text of shown) expect(routed.some((a) => holds(a.text, text)), `"${text}" in the data of the router`).toBe(true)

  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.title)
  await expectUsable(page)
  const everything = [await page.content(), ...(await answers()).map((a) => a.text)]
  for (const text of shown) expect(everything.some((body) => holds(body, text)), `"${text}" in the page`).toBe(true)
  expect(hidden.filter((text) => everything.some((body) => holds(body, text))), 'what the student must not get').toEqual([])
  await page.context().close()
}

// ---- 1. Activities ----

test('a teacher enters activities: both kinds of digits, a wrong value, a conflict and a lost connection', async ({ page, browser, context }, testInfo) => {
  const w = await school(testInfo, 0)
  const [first, second, third, fourth] = w.students
  await logIn(page, w.teacher)
  await page.goto(`/teacher/offerings/${w.offering.id}`)
  await page.locator(`main a[href="/teacher/offerings/${w.offering.id}/activities"]`).click()

  const field = (on: Page, student: Person) => on.getByLabel(`${t.activities}: ${student.fullName}`)
  const save = (on: Page) => bar(on).getByRole('button', { name: t.save })
  const saved = (on: Page) => expect(bar(on).getByText(t.saved, { exact: true })).toBeVisible()
  const all = () => Promise.all(w.students.map((s) => entered(s)))
  const rows = () => db.enteredGrade.count({ where: { offeringId: w.offering.id } })
  await ready(save(page))
  await expect(bar(page)).toContainText(texts(t.withoutGradeCount, { count: 4 }))

  // One wrong value: nothing at all is saved, and the keyboard goes to it
  await field(page, first).fill('17.5')
  await field(page, second).fill('١٨٫٢٥')
  await field(page, third).fill('21')
  // From inside the wrong field. On a short list its message moves the button, and one click must still be enough
  await expect(field(page, third)).toBeFocused()
  await save(page).click()
  const invalid = texts(t.valueInvalid, { max: 20 })
  await expect(field(page, third)).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText(invalid).first()).toBeVisible()
  await expect(field(page, third)).toBeFocused()
  expect(await rows()).toBe(0)
  await expectUsable(page)

  await field(page, third).fill('١٢,5')
  await save(page).dblclick()
  await saved(page)
  expect(await all()).toEqual(['17.5', '18.25', '12.5', null])
  expect(await rows(), 'the double click saves once').toBe(3)
  await expect(bar(page)).toContainText(texts(t.withoutGradeCount, { count: 1 }))

  // Admin saves in between: another student stays, the same one is a conflict
  const admin = await as(browser, ADMIN)
  await open(admin, `/admin/offerings/${w.offering.id}/activities`, save(admin))
  await field(admin, first).fill('16')
  await save(admin).click()
  await saved(admin)

  await field(page, first).fill('19')
  await field(page, fourth).fill('١٠')
  await save(page).click()
  await expect(bar(page).getByText(t.conflict)).toBeVisible()
  await expect(bar(page)).toContainText(`${first.fullName}: ${texts(t.savedNow, { grade: '16' })}`)
  await expect(field(page, first)).toHaveValue('19')
  await expect(field(page, fourth)).toHaveValue('١٠')
  expect(await all()).toEqual(['16', '18.25', '12.5', null])
  await expectUsable(page)
  await save(page).click()
  await saved(page)
  expect(await all()).toEqual(['19', '18.25', '12.5', '10'])

  // No connection: what was typed stays, and is saved later
  await context.setOffline(true)
  await field(page, second).fill('15.75')
  await field(page, third).fill('')
  await save(page).click()
  await expect(bar(page).getByText(messages.bulk.noAnswer)).toBeVisible()
  await expect(field(page, second)).toHaveValue('15.75')
  await expect(field(page, third)).toHaveValue('')
  expect(await all()).toEqual(['19', '18.25', '12.5', '10'])
  await context.setOffline(false)
  await save(page).click()
  await saved(page)
  expect(await all()).toEqual(['19', '15.75', null, '10'])

  // Both pages of staff show what is saved
  await page.reload()
  await expect(field(page, second)).toHaveValue('15.75')
  await admin.reload()
  await expect(field(admin, first)).toHaveValue('19')
  await expect(field(admin, third)).toHaveValue('')
  await admin.context().close()
})

// ---- 2. The semester recitation ----

test('a teacher records semester recitations, admin changes one, and the students see them', async ({ page, browser }, testInfo) => {
  const w = await school(testInfo, 1, { students: 3 })
  const [first, second, third] = w.students
  const admin = await as(browser, ADMIN)

  await admin.goto('/admin/recitations')
  await admin.getByText(recitation.requiredTitle).click()
  const label = `${messages.academics.studyYear[1]} · ${semesters.FIRST}`
  const saveHizb = admin.getByRole('button', { name: `${messages.ui.save}: ${label}`, exact: true })
  await ready(saveHizb)
  await admin.getByRole('textbox', { name: label, exact: true }).fill('٥ 6')
  await saveHizb.click()
  await expect(admin.getByText(recitation.requiredSaved)).toBeVisible()
  const hizb = await db.requiredHizb.findUniqueOrThrow({ where: { studyYear_semester: { studyYear: 1, semester: 'FIRST' } } })
  expect(hizb.numbers).toEqual([5, 6])
  await expectUsable(admin)

  await logIn(page, w.teacher)
  await page.goto(`/teacher/offerings/${w.offering.id}/recitations`)
  const save = bar(page).getByRole('button', { name: recitation.save })
  await ready(save)
  await page.getByRole('button', { name: `${recitation.PASSED}: ${first.fullName}`, exact: true }).click()
  await page.getByRole('button', { name: `${recitation.NOT_PASSED}: ${second.fullName}`, exact: true }).click()
  await expectUsable(page)
  await save.dblclick()
  await expect(bar(page).getByText(recitation.saved)).toBeVisible()
  const stored = () => db.semesterRecitation.findMany({
    where: { classId: w.klass.id }, orderBy: { student: { fullName: 'asc' } },
    select: { studentId: true, result: true, hizbNumbers: true, cancelledAt: true },
  })
  const row = (student: Person, result: string) => ({ studentId: student.id, result, hizbNumbers: [5, 6], cancelledAt: null })
  expect(await stored()).toEqual([row(first, 'PASSED'), row(second, 'NOT_PASSED')])

  // Admin changes one of them, with a confirmation
  const numbers = [5, 6].join(SEPARATOR)
  await admin.goto(`/admin/recitations?year=${w.year.id}&semester=FIRST&class=${w.klass.id}`)
  const item = admin.locator('main li').filter({ hasText: first.fullName }).first()
  await item.getByText(`${recitation.history} (1)`).click()
  const edit = admin.getByRole('button', {
    name: texts(messages.academics.pages.actionsFor, { action: messages.academics.pages.editEntry, name: first.fullName }),
  })
  await ready(edit)
  await edit.click()
  await cancel(admin).click()
  await expect(edit).toBeFocused()
  await edit.click()
  await dialog(admin).getByRole('radio', { name: recitation.NOT_PASSED, exact: true }).check()
  await expectUsable(admin)
  await dialog(admin).getByRole('button', { name: messages.ui.save }).dblclick()
  await expect(item.getByText(texts(recitation.result, { numbers, result: recitation.NOT_PASSED })).first()).toBeVisible()
  await expectKeptFocus(admin)
  expect(await stored()).toEqual([row(first, 'NOT_PASSED'), row(second, 'NOT_PASSED')])
  expect(await db.semesterRecitationChange.count({ where: { recitation: { studentId: first.id } } })).toBe(1)
  await admin.context().close()

  await expectStudentSees(browser, first, [texts(recitation.result, { numbers, result: recitation.NOT_PASSED })], [second.fullName])
  await expectStudentSees(browser, third, [recitation.none], [first.fullName])
})

// ---- 3. The release ----

test('admin releases with warnings, takes one student out and counts the missing as zero; students see nothing early', async ({ page, browser }, testInfo) => {
  const w = await school(testInfo, 2)
  const [first, second, third, fourth] = w.students
  const midterm = await insertGradedExam(w, 'MIDTERM', 40)
  const final = await insertGradedExam(w, 'FINAL', 30)
  const extra = await insertGradedExam(w, 'ADDITIONAL', 10, { open: true })
  for (const [student, a, b] of [[first, 3, 2], [second, 4, 2], [third, 4, 4], [fourth, 3, 3]] as const) {
    await sit(midterm, student, a)
    await sit(final, student, b)
  }
  await enter(w, first, null, 17.35, 20)
  await enter(w, first, extra, 7.25, 10)
  await enter(w, second, null, 18, 20)
  await enter(w, second, extra, 8, 10)

  const outOf = (grade: string, max: number) => texts(t.outOf, { grade, max })
  const exams = [outOf('30', 40), outOf('15', 30)]
  // The activities, the admin grade of an exam without results, and every sum with them
  const secret = [outOf('17.4', 20), outOf('7.3', 10), '17.35', '7.25', '69.6', t.adminGrade, second.fullName]
  await expectStudentSees(browser, first, [...exams, texts(t.partial, { sum: '45', total: '70' }), t.partNone], [...secret, t.passed])

  await logIn(page, ADMIN)
  await open(page, releasePath(w), releaseButton(page))
  const offering = card(page, w.offering.name)
  await expect(offering).toContainText(texts(t.counts, { ready: 2, notReady: 2, released: 0 }))
  await offering.getByRole('checkbox').first().check()
  await offering.getByText(t.readyStudents).click()
  await offering.getByRole('checkbox', { name: new RegExp(second.fullName) }).uncheck()
  await offering.getByText(t.notReadyStudents).click()
  const missing = texts(t.notReady, { parts: [extra.name, t.activities].join(SEPARATOR) })
  await expect(offering).toContainText(missing)
  await expectUsable(page)

  const confirmRelease = dialog(page).getByRole('button', { name: t.release, exact: true })
  const warnings = [
    texts(messages.warning.W47, { count: 2 }),
    texts(messages.warning.W48, { exam: extra.name }),
  ]
  await releaseButton(page).click()
  await expect(dialog(page)).toContainText(texts(t.confirmRelease, { count: 1, subject: w.offering.name }))
  await cancel(page).click()
  await expect(releaseButton(page)).toBeFocused()
  await releaseButton(page).click()
  await confirmRelease.click()
  for (const text of warnings) await expect(warning(page)).toContainText(text)
  await expectUsable(page)
  await backFromWarning(page)
  await expect(releaseButton(page)).toBeFocused()
  expect(await releasedOf(w.students)).toBe(0)

  await releaseButton(page).click()
  await confirmRelease.click()
  await goOn(page).dblclick()
  await expect(page.getByText(t.releaseDone)).toBeVisible()
  await expectKeptFocus(page)
  expect(await releasedOf([first])).toBe(1)
  expect(await releasedOf(w.students)).toBe(1)
  expect(await db.gradeRelease.count({ where: { enrollmentId: first.enrollments[0] } }), 'one release for a double click').toBe(1)

  // The grade is there from the next request, with all its parts
  await expectStudentSees(
    browser, first, [...exams, outOf('17.4', 20), outOf('7.3', 10), '69.6', t.passed], [t.adminGrade, second.fullName]
  )
  await expectStudentSees(browser, second, [texts(t.partial, { sum: '55', total: '70' })], [outOf('18', 20), t.subjectGrade, t.passed])

  // Count the missing as zero
  await expect(offering).toContainText(texts(t.counts, { ready: 1, notReady: 2, released: 1 }))
  if (!(await offering.getByRole('button', { name: `${t.chooseAll}: ${w.offering.name}` }).isVisible())) {
    await offering.getByText(t.notReadyStudents).click()
  }
  await offering.getByRole('button', { name: `${t.chooseAll}: ${w.offering.name}` }).click()
  const fill = offering.getByRole('button', { name: `${t.fillZero}: ${w.offering.name}` })
  await fill.click()
  await expect(dialog(page)).toContainText(texts(t.confirmZero, { count: 2 }))
  await cancel(page).click()
  await expect(fill).toBeFocused()
  await fill.click()
  await dialog(page).getByRole('button', { name: t.fillZero }).dblclick()
  await expect(offering).toContainText(texts(t.counts, { ready: 3, notReady: 0, released: 1 }))
  await expectKeptFocus(page)
  for (const student of [third, fourth]) {
    expect([await entered(student), await entered(student, extra)]).toEqual(['0', '0'])
    expect(await db.enteredGrade.count({ where: { enrollmentId: student.enrollments[0] } })).toBe(2)
  }

  // Also the student who was taken out before
  if (!(await offering.getByRole('checkbox').first().isChecked())) await offering.getByRole('checkbox').first().check()
  await releaseButton(page).click()
  await expect(dialog(page)).toContainText(texts(t.confirmRelease, { count: 3, subject: w.offering.name }))
  await confirmRelease.click()
  await expect(warning(page)).toContainText(warnings[1])
  await goOn(page).click()
  await expect(page.getByText(t.releaseDone)).toBeVisible()
  await expectKeptFocus(page)
  expect(await releasedOf(w.students)).toBe(4)
  await expect(offering).toContainText(texts(t.counts, { ready: 0, notReady: 0, released: 4 }))
  await expectStudentSees(browser, fourth, [outOf('0', 20), '52.5', t.failed], [first.fullName, '69.6'])
})

// ---- 4. Changes after the release ----

test('a released grade is corrected, then the percentages and the pass mark change', async ({ page, browser }, testInfo) => {
  const w = await school(testInfo, 3)
  const [first, second, third, fourth] = w.students
  const midterm = await insertGradedExam(w, 'MIDTERM', 40)
  const final = await insertGradedExam(w, 'FINAL', 30)
  const extra = await insertGradedExam(w, 'ADDITIONAL', 10)
  for (const [student, a, b, activities] of [[first, 3, 2, 17.35], [second, 4, 2, 18], [third, 4, 4, 10], [fourth, 3, 3, 16]] as const) {
    await sit(midterm, student, a)
    await sit(final, student, b)
    await enter(w, student, null, activities, 20)
  }
  await enter(w, first, extra, 7.25, 10)
  await enter(w, second, extra, 8, 10)
  await logIn(page, ADMIN)
  await releaseAll(page, w)

  // The correction of one grade, with the old and the new one in the dialog (1.3)
  await page.goto(`/admin/grades/enrollments/${first.enrollments[0]}`)
  const action = (name: string, part: string) => page.getByRole('button', { name: texts(t.actionFor, { action: name, part }), exact: true })
  const enterMidterm = action(t.enterAdminGrade, midterm.name)
  await ready(enterMidterm)
  await expectUsable(page)
  const field = dialog(page).getByLabel(texts(t.outOf, { grade: t.newGrade, max: 40 }))
  const ask = async () => {
    await enterMidterm.click()
    await field.fill('٢٠')
    await dialog(page).getByRole('button', { name: messages.ui.save }).click()
    await expect(warning(page)).toContainText(texts(messages.warning.W49, { count: 1 }))
  }
  await ask()
  await expect(warning(page)).toContainText(texts(messages.warning.W50, { count: 1 }))
  await expect(warning(page).locator('li').filter({ hasText: first.fullName })).toContainText(/69\.6.*59\.6/)
  await expectUsable(page)
  await backFromWarning(page, () => expect(field).toHaveValue('٢٠'))
  await expect(enterMidterm).toBeFocused()
  expect(await entered(first, midterm)).toBeNull()

  await ask()
  await goOn(page).dblclick()
  await expect(action(t.removeAdminGrade, midterm.name)).toBeVisible()
  await expectKeptFocus(page)
  expect(await entered(first, midterm)).toBe('20')
  expect(await db.enteredGrade.count({ where: { enrollmentId: first.enrollments[0], examId: midterm.id } })).toBe(1)
  await expect(page.locator('main')).toContainText('59.6')
  await expectStudentSees(browser, first, ['59.6', t.failed, texts(t.outOf, { grade: '20', max: 40 })], ['69.6', t.adminGrade])

  // The percentages: the first student passes again
  await page.goto(`/admin/offerings/${w.offering.id}/percentages`)
  const save = page.getByRole('button', { name: messages.ui.save, exact: true })
  await ready(save)
  // The message under a wrong field moves the button, and one click must still be enough
  const last = page.getByLabel(`${t.activities} (%)`)
  await last.fill('')
  await save.click()
  await expect(last).toHaveAttribute('aria-invalid', 'true')
  await expect(last).toBeFocused()
  for (const [name, value] of [[midterm.name, '30'], [final.name, '30'], [extra.name, '10'], [t.activities, '30']]) {
    await page.getByLabel(`${name} (%)`).fill(value)
  }
  await expect(page.getByText(texts(t.total, { total: '\u200e100' }))).toBeVisible()
  await expectUsable(page)
  await save.click()
  await expect(warning(page)).toContainText(texts(messages.warning.W49, { count: 4 }))
  await expect(warning(page)).toContainText(texts(messages.warning.W50, { count: 1 }))
  await expect(warning(page).locator('li').filter({ hasText: first.fullName })).toContainText(/59\.6.*63\.3/)
  await cancel(page).click()
  await expect(save).toBeFocused()
  const percentages = async () => [
    ...(await Promise.all([midterm, final].map(async (e) => Number((await db.exam.findUniqueOrThrow({ where: { id: e.id } })).percentage)))),
    Number((await db.offering.findUniqueOrThrow({ where: { id: w.offering.id } })).activitiesPercentage),
  ]
  expect(await percentages()).toEqual([40, 30, 20])
  await save.click()
  await goOn(page).dblclick()
  await expect(page).toHaveURL(`/admin/offerings/${w.offering.id}`)
  expect(await percentages()).toEqual([30, 30, 30])
  await expect(page.locator('main')).toContainText('63.3')
  await expectStudentSees(browser, first, ['63.3', t.passed], ['59.6'])

  // The pass mark of the year
  await page.goto(`/admin/academic-years/${w.year.id}`)
  const savePassMark = page.getByRole('button', { name: t.savePassMark })
  await ready(savePassMark)
  await page.getByLabel(t.passMark).fill('65')
  await savePassMark.click()
  await expect(warning(page)).toContainText(texts(messages.warning.W50, { count: 1 }))
  await expectUsable(page)
  await cancel(page).click()
  await expect(savePassMark).toBeFocused()
  const passMark = async () => (await db.academicYear.findUniqueOrThrow({ where: { id: w.year.id } })).passMark
  expect(await passMark()).toBe(60)
  await savePassMark.click()
  await goOn(page).dblclick()
  await expect(page.getByText(messages.academics.new.saved)).toBeVisible()
  await expectKeptFocus(page)
  expect(await passMark()).toBe(65)
  await expectStudentSees(browser, first, ['63.3', t.failed], [t.passed])

  // A grade without its activities is partial again (7.3)
  await page.goto(`/admin/grades/enrollments/${second.enrollments[0]}`)
  const remove = action(t.removeGrade, t.activities)
  await ready(remove)
  await remove.click()
  await dialog(page).getByRole('button', { name: t.removeGrade }).click()
  await expect(warning(page)).toContainText(texts(messages.warning.W51, { count: 1 }))
  await expectUsable(page)
  await goOn(page).dblclick()
  await expect(remove).toHaveCount(0)
  await expectKeptFocus(page)
  expect(await entered(second)).toBeNull()
  expect(await releasedOf([second])).toBe(0)
  await expectStudentSees(browser, second, [t.partNone], [t.passed, t.failed])

  // Admin ends the release of another one (6.10)
  await page.goto(`/admin/grades/enrollments/${third.enrollments[0]}`)
  const end = page.getByRole('button', { name: t.endRelease, exact: true })
  await ready(end)
  await end.click()
  await expect(warning(page)).toContainText(texts(messages.warning.W51, { count: 1 }))
  await cancel(page).click()
  await expect(end).toBeFocused()
  await end.click()
  await goOn(page).dblclick()
  await expect(end).toHaveCount(0)
  await expectKeptFocus(page)
  expect(await releasedOf([third])).toBe(0)
})

// ---- 5. Exam results that wait ----

test('exam results that arrive after the release wait for the decision of admin', async ({ page, browser }, testInfo) => {
  const w = await school(testInfo, 4, { students: 2 })
  const [first, second] = w.students
  const midterm = await insertGradedExam(w, 'MIDTERM', 40)
  const final = await insertGradedExam(w, 'FINAL', 30)
  const extra = await insertGradedExam(w, 'ADDITIONAL', 10, { open: true })
  for (const [student, a, activities, admin] of [[first, 3, 17.35, 7.25], [second, 4, 18, 8]] as const) {
    await sit(midterm, student, a)
    await sit(final, student, 2)
    await enter(w, student, null, activities, 20)
    await enter(w, student, extra, admin, 10)
  }
  await logIn(page, ADMIN)
  await releaseAll(page, w)

  // Now the results of the third exam are out, and they do not replace what admin entered (3.7)
  const { startsAt } = await db.exam.findUniqueOrThrow({ where: { id: extra.id } })
  await db.exam.update({ where: { id: extra.id }, data: { endsAt: new Date(startsAt!.getTime() + 2 * HOUR) } })
  await sit(extra, first, 4)
  await sit(extra, second, 4)

  await page.goto('/admin/dashboard')
  // At the top of the page, and on the card
  const waiting = page.locator('main a[href="/admin/grades/results"]')
  await expect(waiting).toHaveCount(2)
  for (const link of await waiting.all()) await expect(link).toContainText(/\d/)
  await waiting.first().click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.pendingTitle)
  const button = (action: string, student: Person) => page.getByRole('button', {
    name: texts(t.actionFor, { action, part: [student.fullName, w.offering.name, extra.name].join(SEPARATOR) }), exact: true,
  })
  const use = button(t.useResult, first)
  await ready(use)
  const item = (student: Person) => page.locator('main li').filter({ has: page.getByRole('heading', { name: student.fullName }) })
  await expect(item(first)).toContainText(texts(t.outOf, { grade: '7.25', max: 10 }))
  await expect(item(first)).toContainText(texts(t.outOf, { grade: '10', max: 10 }))
  await expectUsable(page)

  const decisions = (student: Person) => db.examResultDecision.findMany({
    where: { enrollmentId: student.enrollments[0], examId: extra.id }, orderBy: { number: 'asc' }, select: { kind: true },
  })
  const before = { first: (await decisions(first)).length, second: (await decisions(second)).length }
  await use.click()
  await expect(warning(page)).toContainText(texts(messages.warning.W49, { count: 1 }))
  await expect(warning(page).locator('li').filter({ hasText: first.fullName })).toContainText(/69\.6.*72\.4/)
  await cancel(page).click()
  await expect(use).toBeFocused()
  await use.click()
  await goOn(page).dblclick()
  await expect(page.getByText(t.decisionSaved)).toBeVisible()
  await expect(item(first)).toHaveCount(0)
  await expectKeptFocus(page)
  expect((await decisions(first)).slice(before.first)).toEqual([{ kind: 'USED' }])
  expect(await entered(first, extra)).toBeNull()

  await button(t.keepGrade, second).dblclick()
  await expect(item(second)).toHaveCount(0)
  await expect(page.getByText(t.decisionSaved)).toBeVisible()
  await expectKeptFocus(page)
  expect((await decisions(second)).slice(before.second)).toHaveLength(1)
  expect(await entered(second, extra)).toBe('8')

  await expectStudentSees(browser, first, ['72.4', texts(t.outOf, { grade: '10', max: 10 })], ['69.6'])
  await expectStudentSees(browser, second, ['81', texts(t.outOf, { grade: '8', max: 10 })], [first.fullName])
})

// ---- 6. The move to the next year ----

test('after the last release a student moves up, and one who failed waits for admin', async ({ page, browser }, testInfo) => {
  // The year that just ended, with its next class in the current one
  const current = await currentYear()
  const w = await school(testInfo, 5, {
    students: 2, subjects: ['FIRST', 'SECOND'], year: current.startDate.getUTCFullYear() - 1,
  })
  const [passing, failing] = w.students
  const next = await insertStructureClass(current.id, `صف السنة الثانية ${w.code}`, 2, [{ name: `مادة تالية ${w.code}` }])
  await db.class.update({ where: { id: w.klass.id }, data: { nextClassId: next.id } })
  for (const subject of [0, 1]) {
    const midterm = await insertGradedExam(w, 'MIDTERM', 40, { subject })
    const final = await insertGradedExam(w, 'FINAL', 40, { subject })
    for (const student of w.students) {
      // The second student fails the second subject
      const fails = student === failing && subject === 1
      await sit(midterm, student, fails ? 1 : 3, subject)
      await sit(final, student, fails ? 1 : 3, subject)
      await enter(w, student, null, fails ? 5 : 18, 20, subject)
    }
  }
  const memberships = (student: Person) => db.classMembership.findMany({
    where: { studentId: student.id }, orderBy: { openedAt: 'asc' }, select: { classId: true, result: true },
  })

  await logIn(page, ADMIN)
  await releaseAll(page, w)
  await expectKeptFocus(page)
  await expectUsable(page)
  expect(await releasedOf(w.students)).toBe(4)
  expect(await memberships(passing)).toEqual([{ classId: w.klass.id, result: 'PASSED' }, { classId: next.id, result: null }])
  expect(await memberships(failing)).toEqual([{ classId: w.klass.id, result: null }])

  await page.goto('/admin/dashboard')
  await page.locator('main a[href="/admin/grades/decisions"]').first().click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.decisionsTitle)
  const item = (student: Person) => page.locator('main li').filter({ has: page.getByRole('heading', { name: student.fullName }) })
  await expect(item(failing)).toContainText(w.klass.name)
  await expect(item(failing)).toContainText(w.klass.offerings[1].name)
  await expect(item(failing)).toContainText(t.failed)
  await expect(item(failing)).toContainText('25')
  await expect(item(failing)).not.toContainText(w.klass.offerings[0].name)
  await expect(item(passing)).toHaveCount(0)
  await expectUsable(page)
  await item(failing).getByRole('link', { name: t.recordResult }).click()
  await expect(page).toHaveURL(`/admin/classes/${w.klass.id}/results`)

  for (const [student, moved] of [[passing, true], [failing, false]] as const) {
    const own = await as(browser, student)
    await own.goto('/student/classes')
    await expect(own.getByText(w.klass.name)).toBeVisible()
    await expect(own.getByText(next.name)).toHaveCount(moved ? 1 : 0)
    await expectUsable(own)
    await own.context().close()
  }
  await expectStudentSees(browser, passing, ['78', t.passed], [failing.fullName, t.failed])
  await expectStudentSees(browser, failing, ['78', '25', t.failed], [passing.fullName])
})
