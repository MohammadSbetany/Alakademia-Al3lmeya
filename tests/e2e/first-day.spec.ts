import { expect, test, type Page } from '@playwright/test'
import { messages } from './accounts'
import { newPerson } from './db'
import { closeSite, JOURNEY_URL, look, openSite, rest, visit } from './journey-site'
import {
  addStudents, assignTeacher, clock, createAccounts, createClass, createSubjects, createYear, follow, go, importQuestions, inDays, linkTo, main,
  openExam, openOffering, pickQuestions, planLectures, publishExam, setExam, setHizb, uploadBook, type Question,
} from './journey-steps'

// The first day of the real site: one admin and nothing else. The steps are those of docs/user-guide/admin.md, in its order.
// On the way every empty page says what comes next, and a new teacher and a new student look at pages without anything

test.use({ baseURL: JOURNEY_URL, actionTimeout: 15_000 })
test.afterAll(closeSite)

const a = messages.academics
const hint = messages.emptyHint
const FIQH = 'الفقه'
const CLASS = 'السنة الأولى صباحي'
const QUESTIONS: Question[] = [1, 2].map((n) => ({
  text: `ما حكم المسألة التجريبية رقم ${n}؟`, right: `الجواب الصحيح ${n}`, wrong: [`خطأ أول ${n}`, `خطأ ثانٍ ${n}`, `خطأ ثالث ${n}`],
}))

/** Opens a page and looks at it. The first text is what is missing, the second what comes next */
async function empty(page: Page, path: string, ...texts: string[]) {
  await rest(page)
  await page.goto(path)
  for (const text of texts) await expect(main(page).getByText(text, { exact: true }).first()).toBeVisible()
  await look(page, path.replaceAll('/', '-'))
}

/** The card on the main page of admin, and the page behind its button */
async function nextStep(page: Page, text: string, link: string) {
  await rest(page)
  await page.goto('/admin/dashboard')
  const card = main(page).locator('section').filter({ has: page.getByRole('heading', { name: hint.start }) })
  await expect(card).toContainText(text)
  await look(page, 'next-step')
  await follow(card.getByRole('link', { name: link }))
}

test('an academy from nothing, in the order of the guide', async ({ browser }, info) => {
  test.setTimeout(600_000)
  const person = (number: number, fullName: string, role?: 'ADMIN' | 'TEACHER') => ({ ...newPerson(info, 28, number, role), fullName })
  const admin = person(0, 'سليمان الخطيب', 'ADMIN')
  const teacher = person(1, 'يوسف النجار', 'TEACHER')
  const student = person(2, 'أنس قاسم')
  await openSite(admin)

  await visit(browser, admin, async (page) => {
    await nextStep(page, hint.startYear, a.new.academicYears)
    await expect(main(page)).toContainText(hint.year)
    for (const path of ['/admin/classes', '/admin/classes/create', '/admin/recitations']) await empty(page, path, a.new.noYears, hint.yearFirst)
    await follow(linkTo(page, a.new.academicYears))
    await empty(page, '/admin/books', a.new.noSubjects, hint.books)
    await empty(page, '/admin/question-bank', a.new.noSubjects, hint.banks)
    await empty(page, '/admin/exams', messages.exams.empty, hint.exams)
    await empty(page, '/admin/lectures', messages.lectures.noLectures, hint.lectures)
    await empty(page, '/admin/grades/release', hint.noOfferings, hint.offerings)
    await empty(page, '/admin/ready-results', messages.readyResults.none, hint.ready)
    const year = await createYear(page, { start: inDays(0), end: inDays(366), firstEnd: inDays(100), secondStart: inDays(110) })
    await expect(main(page)).toContainText(a.note.noFirstYearClass)

    await nextStep(page, hint.startSubjects, a.new.subjects)
    await empty(page, '/admin/classes/create', a.new.noSubjects, hint.subjectsLater)
    await createSubjects(page, [FIQH])

    await nextStep(page, hint.startClass, a.pages.createClass)
    const path = await createClass(page, { name: CLASS, year, studyYear: 1, first: [FIQH] })
    await look(page, 'class')
    await empty(page, `${path}/students/add`, hint.noStudentAccounts, hint.studentAccounts)
    await openOffering(page, CLASS, FIQH)
    for (const text of [a.pages.noTeacherAccounts, hint.teacherAccounts, hint.offeringStudents, hint.offeringLectures]) await expect(main(page)).toContainText(text)
    await look(page, 'offering')

    await nextStep(page, hint.startTeachers, messages.accounts.create.title)
    await createAccounts(page, [teacher], 'TEACHER')
    await nextStep(page, hint.startStudents, messages.accounts.create.title)
    await createAccounts(page, [student], 'STUDENT')
    await page.goto('/admin/dashboard')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByText(hint.start)).toHaveCount(0)
  })

  await visit(browser, teacher, async (page) => {
    await page.goto('/teacher/dashboard')
    await look(page, 'teacher')
    for (const path of ['offerings', 'lectures', 'question-bank']) await empty(page, `/teacher/${path}`, a.note.noAssignments, hint.assigned)
    await empty(page, '/teacher/exams', messages.exams.empty, hint.teacherExams)
    await empty(page, '/books', messages.books.empty, hint.teacherBooks)
  })
  await visit(browser, student, async (page) => {
    await page.goto('/student/dashboard')
    await look(page, 'student')
    await empty(page, '/student/classes', a.note.noClasses, hint.enrolled)
    await empty(page, '/student/subjects', a.note.noCurrentSubjects, hint.enrolled)
    await empty(page, '/student/lectures', messages.lectures.noNextLectures, hint.ownLectures)
    await empty(page, '/student/attendance', messages.lectures.noPastLectures, hint.attendance)
    await empty(page, '/student/exams', messages.examTaking.none, hint.ownExams)
    await empty(page, '/student/grades', messages.grades.none, hint.ownGrades)
    await empty(page, '/student/practice', messages.practice.noSubjects, hint.enrolled)
    await empty(page, '/books', messages.books.empty, hint.studentBooks)
  })

  await visit(browser, admin, async (page) => {
    await openOffering(page, CLASS, FIQH)
    await assignTeacher(page, teacher)
    await go(page, a.new.classes, new RegExp(CLASS))
    await addStudents(page, [student])
    await uploadBook(page, FIQH)
  })

  // The hizb, the lectures and the questions come later than the teacher and the student
  await visit(browser, teacher, async (page) => {
    await go(page, a.page.myOfferings, new RegExp(FIQH))
    await expect(main(page)).toContainText(hint.adminAddsLectures)
    await look(page, 'teacher-offering')
    await follow(linkTo(page, messages.semesterRecitation.title))
    await expect(main(page)).toContainText(hint.adminSetsHizb)
    await look(page, 'teacher-recitation')
    await empty(page, '/teacher/lectures', messages.lectures.noLectures, hint.adminAddsLectures)
    await go(page, messages.exams.title, new RegExp(messages.exams.type.MIDTERM), messages.examsNew.addQuestions)
    await expect(main(page)).toContainText(hint.bank)
    await look(page, 'teacher-empty-bank')
    await follow(linkTo(page, messages.questionBank.title))
  })
  await visit(browser, student, async (page) => {
    await go(page, a.page.myClasses, new RegExp(CLASS))
    await look(page, 'student-class')
    await empty(page, '/student/grades', messages.grades.none, hint.ownGrades)
  })

  await visit(browser, admin, async (page) => {
    await setHizb(page, 1, 'FIRST', '1')
    await openOffering(page, CLASS, FIQH)
    await planLectures(page, 2)
    await importQuestions(page, FIQH, QUESTIONS)
    await openOffering(page, CLASS, FIQH)
    await openExam(page, new RegExp(messages.exams.type.MIDTERM))
    await pickQuestions(page, QUESTIONS)
    await setExam(page, { from: -5, to: 24 * 60, minutes: 30 })
    await publishExam(page)
    await look(page, 'exam')
  })

  await visit(browser, student, async (page) => {
    await go(page, messages.examTaking.listTitle, new RegExp(FIQH))
    await look(page, 'student-exam')
    await go(page, messages.lectures.page.mine)
    await expect(main(page).getByRole('article')).not.toHaveCount(0)
  })
  await visit(browser, teacher, async (page) => {
    await go(page, messages.lectures.page.mine)
    await expect(main(page)).toContainText(clock(0).day.slice(0, 4))
    await expect(main(page)).toContainText(messages.lectures.recordToday)
  })
})
