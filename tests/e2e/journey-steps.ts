import { expect, type Locator, type Page } from '@playwright/test'
import { testPdf } from '../../scripts/test-pdf'
import { fillText } from '../../src/lib/i18n'
import { lines, makeDocx, t as emptyLine } from '../unit/question-import/make-docx'
import { messages, RESULT_FROM, type Account } from './accounts'
import { rest } from './journey-site'
import { ready } from './lecture-checks'

/**
 * What the people of the full journeys do, one function for one thing, and only through the pages. They find a page by the
 * links on the way, as a person does, and not by its address.
 */

const a = messages.academics
const x = messages.examsNew
const t = messages.examTaking
const g = messages.grades
const r = messages.semesterRecitation

// ---- Everybody ----

export const main = (page: Page) => page.getByRole('main')
export const heading = (page: Page) => page.getByRole('heading', { level: 1 })
export const dialog = (page: Page) => page.getByRole('dialog')
export const inDialog = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true })
export const button = (of: Page | Locator, name: string | RegExp) => of.getByRole('button', { name, exact: typeof name === 'string' })

export async function press(control: Locator) {
  await ready(control)
  await control.click()
}

/** Clicks a link of the page and waits for the page behind it */
export async function follow(link: Locator) {
  const page = link.page()
  await rest(page)
  const href = await link.getAttribute('href')
  await link.click()
  await expect(page).toHaveURL((url) => url.pathname === new URL(href!, url).pathname)
  await expect(heading(page)).toBeVisible()
}

export const linkTo = (page: Page, name: string | RegExp) => main(page).getByRole('link', { name }).first()

/** From the main page of this person, through these links */
export async function go(page: Page, ...names: (string | RegExp)[]) {
  await follow(page.getByRole('link', { name: messages.app.name }).first())
  for (const name of names) await follow(linkTo(page, name))
}

/** A warning of the academic rules, which must be this one, and the admin goes on */
export async function continueAfter(page: Page, ...warnings: string[]) {
  await expect(dialog(page).getByRole('heading', { name: messages.warning.title })).toBeVisible()
  for (const warning of warnings) await expect(dialog(page)).toContainText(warning)
  await inDialog(page, messages.warning.continue).click()
}

/** Days and times as a person in Hebron reads them on the clock */
export const clock = (minutesFromNow: number) => {
  const text = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Hebron', dateStyle: 'short', timeStyle: 'short' })
    .format(new Date(Date.now() + minutesFromNow * 60_000))
  const [day, time] = text.split(' ')
  return { day, time }
}
export const inDays = (days: number) => {
  const date = new Date(`${clock(0).day}T00:00:00Z`)
  return new Date(date.getTime() + days * 86_400_000).toISOString().slice(0, 10)
}

// ---- Admin: the start of a year ----

export type YearPlan = { start: string; end: string; firstEnd: string; secondStart: string }

export async function createYear(page: Page, { start, end, firstEnd, secondStart }: YearPlan) {
  await go(page, a.new.academicYears)
  const create = button(page, a.pages.createYear)
  await ready(create)
  const part = (name: string) => page.getByRole('group', { name, exact: true })
  await part(a.pages.year).getByLabel(a.new.startDate).fill(start)
  await part(a.pages.year).getByLabel(a.new.endDate).fill(end)
  await part(a.semester.FIRST).getByLabel(a.new.endDate).fill(firstEnd)
  await part(a.semester.SECOND).getByLabel(a.new.startDate).fill(secondStart)
  await create.click()
  await expect(page).toHaveURL(/\/admin\/academic-years\/[\w-]+$/)
  return page.url().split('/').pop()!
}

export async function createSubjects(page: Page, names: string[]) {
  await go(page, a.new.subjects)
  for (const name of names) {
    await ready(button(page, a.new.addSubject))
    await page.getByLabel(a.pages.subjectName).fill(name)
    await button(page, a.new.addSubject).click()
    await expect(page.getByRole('heading', { name, level: 2, exact: true })).toBeVisible()
    await expect(page.getByLabel(a.pages.subjectName)).toHaveValue('')
  }
}

type NewClass = {
  name: string
  year: string
  studyYear: 1 | 2 | 3 | 4
  first?: string[]
  second?: string[]
  /** These subjects are taught together with another class */
  shared?: string[]
}

/** Returns the address of its page */
export async function createClass(page: Page, { name, year, studyYear, first = [], second = [], shared = [] }: NewClass) {
  await go(page, a.new.classes, a.pages.createClass)
  const save = button(page, a.pages.createClass)
  await ready(save)
  await page.getByLabel(a.pages.className).fill(name)
  await page.getByLabel(a.pages.year).selectOption(year)
  await page.getByLabel(a.pages.studyYear).selectOption(String(studyYear))
  for (const [semester, subjects] of [['FIRST', first], ['SECOND', second]] as const) {
    const part = page.getByRole('group', { name: a.semester[semester], exact: true })
    for (const [index, subject] of subjects.entries()) {
      await expect(save).toBeEnabled()
      await button(part, fillText(a.pages.addToSemester, { semester: a.semester[semester] })).click()
      const choice = part.getByRole('combobox', { name: a.pages.subject }).nth(index)
      await choice.selectOption({ label: subject })
      const card = part.locator('div').filter({ has: page.getByRole('button', { name: `${a.action.removed}: ${subject}`, exact: true }) }).first()
      await card.getByRole('radio', { name: shared.includes(subject) ? new RegExp(a.new.existingOffering) : new RegExp(a.new.newOffering) }).check()
    }
  }
  await save.click()
  await expect(page).toHaveURL(/\/admin\/classes\/(?!create)[\w-]+$/)
  await expect(heading(page)).toHaveText(name)
  return new URL(page.url()).pathname
}

export async function createAccounts(page: Page, people: Account[], role: 'TEACHER' | 'STUDENT') {
  const c = messages.accounts
  await go(page, c.title, c.create.title)
  for (const [index, person] of people.entries()) {
    if (index > 0) await button(page, c.create.another).click()
    const create = button(page, c.create.title)
    await ready(create)
    await page.getByLabel(c.fullName).fill(person.fullName)
    await page.getByLabel(messages.fields.phoneNumber).fill(person.phoneNumber)
    await page.getByLabel(messages.fields.idNumber).fill(person.idNumber)
    await page.getByLabel(c.role).selectOption(role)
    await create.click()
    await expect(page.getByRole('heading', { name: `${c.create.done} ${person.fullName}` })).toBeVisible()
  }
}

/** From the page of the dashboard to a class and the page of one of its subjects */
export async function openClass(page: Page, name: string, year?: string) {
  await go(page, a.new.classes)
  if (year && (await page.getByLabel(a.pages.year).inputValue()) !== year) {
    await page.getByLabel(a.pages.year).selectOption(year)
    await button(page, a.pages.show).click()
    await expect(page).toHaveURL(new RegExp(`year=${year}`))
  }
  await follow(linkTo(page, new RegExp(name)))
}
export async function openOffering(page: Page, className: string, subject: string, year?: string) {
  await openClass(page, className, year)
  const card = main(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: `${a.pages.removeSubject}: ${subject}`, exact: true }) })
  await follow(card.getByRole('link', { name: a.pages.offeringPage }))
}

/** On the page of the offering */
export async function assignTeacher(page: Page, teacher: Account) {
  const assign = button(page, a.new.assignTeacher)
  await ready(assign)
  await page.getByRole('radio', { name: new RegExp(teacher.fullName) }).check()
  await assign.click()
  await expect(button(page, `${a.pages.removeTeacher}: ${teacher.fullName}`)).toBeVisible()
}

/** On the page of the class */
export async function addStudents(page: Page, people: Account[], { startedOn, warnings = [] }: { startedOn?: string; warnings?: string[] } = {}) {
  await follow(linkTo(page, a.new.addStudents))
  const add = button(page, a.new.addStudents)
  await ready(add)
  for (const person of people) await page.getByRole('checkbox', { name: new RegExp(person.fullName) }).check()
  if (startedOn) await page.getByLabel(a.new.startDate).fill(startedOn)
  await add.click()
  if (warnings.length > 0) await continueAfter(page, ...warnings)
  await expect(page.getByText(fillText(a.pages.addedCount, { count: people.length }))).toBeVisible()
  await follow(linkTo(page, a.pages.toClass))
}

export async function uploadBook(page: Page, subject: string) {
  const b = messages.books
  await go(page, b.title, new RegExp(subject))
  const file = page.getByLabel(b.upload, { exact: true })
  await ready(file)
  await file.setInputFiles({ name: `كتاب ${subject}.pdf`, mimeType: 'application/pdf', buffer: testPdf({ pages: 3 }) })
  const card = page.getByRole('region', { name: b.admin.waiting })
  await expect(card).toBeVisible({ timeout: 40_000 })
  await card.getByRole('button', { name: b.publish, exact: true }).click()
  await inDialog(page, b.publish).click()
  await expect(page.getByText(b.admin.published)).toBeVisible()
}

/** The hizb of a semester, before a teacher can record the recitation */
export async function setHizb(page: Page, studyYear: 1 | 2 | 3 | 4, semester: 'FIRST' | 'SECOND', numbers: string) {
  await go(page, r.title)
  const field = page.getByRole('textbox', { name: `${a.studyYear[studyYear]} · ${a.semester[semester]}`, exact: true })
  if (!(await field.isVisible())) await page.getByText(r.requiredTitle).click()
  const save = button(page, `${messages.ui.save}: ${a.studyYear[studyYear]} · ${a.semester[semester]}`)
  await ready(save)
  await field.fill(numbers)
  await save.click()
  await expect(page.getByText(r.requiredSaved)).toBeVisible()
}

/** On the page of the offering: every week on the weekday of today, for `weeks` weeks. Today's lecture runs now (W20) */
export async function planLectures(page: Page, weeks: number) {
  const l = messages.lectures
  const today = clock(0)
  const minute = Number(today.time.slice(0, 2)) * 60 + Number(today.time.slice(3))
  const time = (at: number) => [Math.floor(at / 60), at % 60].map((part) => String(part).padStart(2, '0')).join(':')
  await follow(linkTo(page, l.action.addWeekly))
  const show = button(page, l.new.preview)
  await ready(show)
  await page.getByLabel(l.new.from).fill(today.day)
  await page.getByLabel(l.new.to).fill(inDays((weeks - 1) * 7))
  await page.getByLabel(l.new.weekday).selectOption(String(new Date(`${today.day}T00:00:00Z`).getUTCDay()))
  await page.getByLabel(l.new.start).fill(time(Math.max(0, minute - 10)))
  await page.getByLabel(l.new.end).fill(time(Math.min(1439, minute + 60)))
  await show.click()
  await expect(main(page).getByRole('checkbox')).toHaveCount(weeks)
  await button(page, l.new.create).click()
  await continueAfter(page, l.new.warningName.W20)
  await expect(page).toHaveURL(/\/admin\/lectures\?/)
}

/** The teacher, for the lecture of today */
export async function recordAttendance(page: Page, subject: string, absent: Account[]) {
  const l = messages.lectures
  await go(page, l.page.mine)
  await follow(linkTo(page, `${l.action.record}: ${subject}`))
  for (const person of absent) await press(button(page, `${l.status.ABSENT}: ${person.fullName}`))
  await press(button(page, l.action.restPresent))
  await button(page, l.action.save).click()
  await expect(page.getByText(l.saved)).toBeVisible()
  await expect(page.getByText(l.state.RECORDED)).toBeVisible()
}

// ---- Admin and teachers: questions and exams ----

export type Question = { text: string; right: string; wrong: string[] }

export async function importQuestions(page: Page, subject: string, questions: Question[]) {
  const texts = messages.questionImport
  await go(page, messages.questionBank.title, new RegExp(subject), texts.action.open)
  const file = makeDocx(
    questions
      .map(({ text, right, wrong }) => lines([text, `أ) ${wrong[0]}`, `ب) ${right}`, `ج) ${wrong[1]}`, `د) ${wrong[2]}`, 'الإجابة: ب', 'الصعوبة: سهل'].join('\n')))
      .join(emptyLine(''))
  )
  const input = page.getByLabel(x.chooseFile)
  await ready(input)
  await input.setInputFiles({ name: 'أسئلة.docx', mimeType: 'application/octet-stream', buffer: file })
  await button(page, messages.questionImportNew.preview).click()
  await expect(page.getByText(fillText(texts.totals, { valid: questions.length, errors: 0, duplicates: 0, notes: 0 }))).toBeVisible()
  await press(button(page, texts.action.confirm))
  await inDialog(page, texts.action.confirm).click()
  await expect(page.getByText(fillText(texts.imported, { count: questions.length }))).toBeVisible()
}

/** On the page of the exam. Leaves the page where the questions are chosen, and is back on the page of the exam */
export async function pickQuestions(page: Page, questions: Question[]) {
  await follow(linkTo(page, x.addQuestions))
  for (const { text } of questions) {
    const box = page.getByRole('checkbox', { name: `${x.choose}: ${text}` })
    await ready(box)
    await box.check()
  }
  await button(page, x.addSelected).click()
  await expect(page.getByText(fillText(x.added, { count: questions.length }))).toBeVisible()
  await follow(linkTo(page, x.toExam))
}

/** The dates and the minutes, on the page of the exam. `from` and `to` in minutes from now */
export async function setExam(page: Page, { from, to, minutes }: { from?: number; to?: number; minutes: number }) {
  const duration = page.getByLabel(x.duration)
  await ready(duration)
  for (const [part, at] of [[x.start, from], [x.end, to]] as const) {
    if (at === undefined) continue
    await page.getByLabel(`${x.day}: ${part}`).fill(clock(at).day)
    await page.getByLabel(`${x.time}: ${part}`).fill(clock(at).time)
  }
  await duration.fill(String(minutes))
  await page.locator('form').filter({ has: duration }).getByRole('button', { name: messages.ui.save, exact: true }).click()
  await expect(page.getByText(x.saved, { exact: true })).toBeVisible()
}

export async function publishExam(page: Page) {
  await press(button(page, messages.exams.action.publish))
  await inDialog(page, messages.exams.action.publish).click()
  await expect(button(page, messages.exams.action.unpublish)).toBeVisible()
}

/** From the page of an offering to one of its exams */
export const openExam = (page: Page, name: string | RegExp) => follow(linkTo(page, name))

// ---- Students ----

/** Goes through every question of the exam that is open. Returns how many there are */
export async function answer(page: Page, questions: Question[], choose: (question: Question, index: number) => string | null) {
  await expect(page.getByRole('radio').first()).toBeVisible()
  const count = Number((await page.getByRole('heading', { level: 2, name: /^السؤال 1 من/ }).innerText()).match(/من (\d+)/)![1])
  for (let number = 1; number <= count; number++) {
    await expect(page.getByRole('heading', { level: 2, name: `السؤال ${number} من ${count}` })).toBeVisible()
    const shown = await main(page).innerText()
    const index = questions.findIndex(({ text }) => shown.includes(text))
    expect(index, `an unknown question: ${shown}`).toBeGreaterThanOrEqual(0)
    const option = choose(questions[index], index)
    if (option) {
      await page.getByRole('radio', { name: new RegExp(option) }).check()
      await expect(page.locator('[data-save-state]')).toHaveText(`✓ ${t.saved}`)
    }
    if (number < count) await button(page, t.next).click()
  }
  return count
}

export async function sendAnswers(page: Page) {
  await button(page, t.submit).click()
  await inDialog(page, t.submit).click()
}

/** On the page of the exam */
export async function startExam(page: Page) {
  await press(button(page, t.start))
  await inDialog(page, t.start).click()
  await expect(page).toHaveURL(/\/attempt$/)
}

export async function takeExam(page: Page, exam: string | RegExp, questions: Question[], choose: (question: Question, index: number) => string | null) {
  await go(page, t.listTitle, exam)
  await startExam(page)
  await answer(page, questions, choose)
  await handIn(page)
}

/** Sends the answers and goes back to the page of the exam. There is no result yet */
export async function handIn(page: Page) {
  await sendAnswers(page)
  await expect(page.getByText(RESULT_FROM)).toBeVisible()
  await follow(linkTo(page, messages.examTakingNew.toExam))
}

export const rightly = (question: Question) => question.right
export const wrongly = (question: Question) => question.wrong[0]

/** A demo exam: a draft with a name, from the page of the offering */
export async function addDemo(page: Page, name: string) {
  await press(button(page, messages.exams.action.addDemo))
  await page.getByLabel(x.name).fill(name)
  await button(page, messages.ui.save).click()
  await expect(page).toHaveURL(/\/teacher\/exams\//)
}

/** A practice exam with every question answered rightly */
export async function practise(page: Page, subject: string, questions: Question[], count: number) {
  const p = messages.practice
  await go(page, p.title)
  await press(button(page, `${p.action.new}: ${subject}`))
  await page.getByLabel(messages.practiceNew.count).fill(String(count))
  await inDialog(page, p.action.create).click()
  await expect(page).toHaveURL(/\/student\/practice\/[\w-]+$/)
  await answer(page, questions, rightly)
  await sendAnswers(page)
  await expect(page).toHaveURL(/\/result$/)
}

/** On the page of an exam that this student missed */
export async function requestMakeup(page: Page, reason: string) {
  await press(button(page, messages.makeups.action.request))
  await page.getByLabel(x.reason).fill(reason)
  await button(page, messages.makeupRequestNew.send).click()
  await expect(page.getByText(messages.makeups.sent)).toBeVisible()
}

/** On the page with the requests of all exams. The makeup begins now and lasts `minutes` */
export async function acceptRequest(page: Page, student: Account, minutes: number) {
  const card = page.getByRole('article', { name: student.fullName })
  await press(button(card, `${x.action.accept}: ${student.fullName}`))
  for (const [part, at] of [[x.start, 0], [x.end, minutes]] as const) {
    await card.getByLabel(`${x.day}: ${part}`).fill(clock(at).day)
    await card.getByLabel(`${x.time}: ${part}`).fill(clock(at).time)
  }
  await button(card, x.action.accept).click()
}

// ---- Grades ----

/** On the page of the offering. A grade for each name */
export async function enterActivities(page: Page, grades: Record<string, string>) {
  await follow(linkTo(page, g.activitiesGrades))
  const save = button(page, g.save)
  await ready(save)
  for (const [name, grade] of Object.entries(grades)) await page.getByLabel(`${g.activities}: ${name}`).fill(grade)
  await save.click()
  await expect(page.getByText(g.saved, { exact: true })).toBeVisible()
}

/** Admin, on the page of the offering: the grade of one part of one student by hand. Ends on the same page */
export async function enterGrade(page: Page, student: Account, part: string, grade: string, warnings: string[] = []) {
  await follow(linkTo(page, student.fullName))
  const name = part === g.activities ? g.enterGrade : g.enterAdminGrade
  await press(button(page, fillText(g.actionFor, { action: name, part })))
  await dialog(page).getByRole('textbox').fill(grade)
  await inDialog(page, messages.ui.save).click()
  if (warnings.length > 0) await continueAfter(page, ...warnings)
  await expect(dialog(page)).toBeHidden()
  await follow(linkTo(page, g.toOffering))
}

/** The recitation before year 3, where the page of a student has its form */
export async function reciteForYear3(page: Page) {
  const save = button(page, a.pages.recordRecitation)
  await ready(save)
  await page.getByRole('radio', { name: a.recitation.PASSED, exact: true }).check()
  await save.click()
  await expect(page.getByText(a.new.saved)).toBeVisible()
}

/** On the page of the class */
export async function setNextClass(page: Page, name: string) {
  const form = page.locator('form').filter({ has: page.getByLabel(a.action.nextClass) })
  const save = button(form, messages.ui.save)
  await ready(save)
  const choice = form.getByLabel(a.action.nextClass)
  await choice.selectOption((await choice.locator('option').filter({ hasText: name }).getAttribute('value'))!)
  await save.click()
  await expect(form.getByText(a.new.saved)).toBeVisible()
}

/** Admin, on the page with the results of a class: the result of the year for one student */
export async function recordResult(page: Page, student: Account, result: 'PASSED' | 'STAYED', warnings: string[] = []) {
  const record = button(page, a.new.recordResult)
  await ready(record)
  await page.getByRole('checkbox', { name: new RegExp(student.fullName) }).check()
  await page.getByRole('radio', { name: a.result[result] }).check()
  await record.click()
  if (warnings.length > 0) await continueAfter(page, ...warnings)
  await expect(page.getByText(a.new.saved)).toBeVisible()
}

/** Admin, from the list of the waiting students: one student into a class, and these subjects again */
export async function placeStudent(page: Page, student: Account, className: string, { repeats = [], warnings = [] }: { repeats?: [subject: string, className: string][]; warnings?: string[] } = {}) {
  await go(page, new RegExp(a.page.waiting))
  await follow(main(page).getByRole('listitem').filter({ hasText: student.fullName }).getByRole('link', { name: a.new.place }).first())
  const show = button(page, a.pages.showPlan)
  await ready(show)
  const choice = page.getByLabel(a.pages.targetClass)
  await choice.selectOption((await choice.locator('option').filter({ hasText: className }).getAttribute('value'))!)
  await show.click()
  await expect(button(page, a.new.place)).toBeVisible()
  for (const [subject, name] of repeats) {
    const again = page.getByLabel(subject)
    await again.selectOption((await again.locator('option').filter({ hasText: name }).getAttribute('value'))!)
  }
  await button(page, a.new.place).click()
  if (warnings.length > 0) await continueAfter(page, ...warnings)
  await expect(page.getByText(a.new.placed)).toBeVisible()
}

/** The teacher, on the page of the offering: the semester recitation of one of its classes */
export async function recite(page: Page, className: string, passed: Account[], notPassed: Account[] = []) {
  await follow(linkTo(page, r.title))
  const tab = linkTo(page, className)
  if (await tab.isVisible()) {
    await tab.click()
    await expect(tab).toHaveAttribute('aria-current', 'page')
  }
  for (const [people, result] of [[passed, r.PASSED], [notPassed, r.NOT_PASSED]] as const) {
    for (const person of people) await press(button(page, `${result}: ${person.fullName}`))
  }
  await button(page, r.save).click()
  await expect(page.getByText(r.saved)).toBeVisible()
}

/** A subject on the page "إصدار العلامات" */
export const releaseCard = (page: Page, subject: string) =>
  main(page).getByRole('listitem').filter({ has: page.getByText(subject, { exact: true }) }).first()

/** Admin releases the final grades of these subjects, from the main page */
export async function releaseGrades(page: Page, subjects: string[], warnings: string[] = []) {
  await go(page, new RegExp(g.release))
  const release = button(page, g.release)
  for (const subject of subjects) {
    const box = releaseCard(page, subject).getByRole('checkbox').first()
    await ready(box)
    await box.check()
  }
  await release.click()
  await inDialog(page, g.release).click()
  if (warnings.length > 0) await continueAfter(page, ...warnings)
  await expect(page.getByText(g.releaseDone)).toBeVisible()
}

/** A subject on "علاماتي" of a student */
export const gradeCard = (page: Page, subject: string) =>
  main(page).getByRole('listitem').filter({ has: page.getByRole('heading', { level: 4, name: subject, exact: true }) }).first()
