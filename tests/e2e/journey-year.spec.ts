import { expect, test } from '@playwright/test'
import { fillText, formatDay } from '../../src/lib/i18n'
import { messages, type Account } from './accounts'
import { newPerson } from './db'
import { closeSite, JOURNEY_URL, look, openSite, rest, timePasses, visit } from './journey-site'
import {
  acceptRequest, addDemo, addStudents, answer, assignTeacher, button, clock, continueAfter, createAccounts, createClass, createSubjects, createYear, dialog,
  enterActivities, follow, go, gradeCard, heading, importQuestions, inDays, inDialog, linkTo, main, openClass, openExam,
  openOffering, pickQuestions, planLectures, press, publishExam, recordAttendance, releaseCard, releaseGrades, requestMakeup, rightly, sendAnswers, setExam, setHizb,
  startExam, takeExam, uploadBook, wrongly, type Question,
} from './journey-steps'
import { ready } from './lecture-checks'

// Journey 1: one academic year from the empty site to the next year, as admin, teacher and students live it

test.describe.configure({ mode: 'serial', timeout: 180_000 })
test.use({ baseURL: JOURNEY_URL })

const a = messages.academics
const e = messages.exams
const t = messages.examTaking
const l = messages.lectures
const g = messages.grades
const r = messages.semesterRecitation

const FIQH = 'الفقه'
const TAFSIR = 'التفسير'
const MORNING = 'السنة الثانية صباحي'
const EVENING = 'السنة الثانية مسائي'

const question = (text: string, right: string, ...wrong: string[]): Question => ({ text, right, wrong })
const QUESTIONS = [
  question('ما حكم النية في الوضوء عند جمهور الفقهاء؟', 'فرض', 'سنة', 'مكروهة', 'مباحة'),
  question('كم عدد الصلوات المفروضة في اليوم والليلة؟', 'خمس صلوات', 'ثلاث صلوات', 'أربع صلوات', 'ست صلوات'),
  question('كم مدة المسح على الخفين للمقيم؟', 'يوم وليلة', 'ثلاثة أيام', 'أسبوع', 'يومان'),
  question('ما نصاب الزكاة في الإبل؟', 'خمس من الإبل', 'ثلاث من الإبل', 'عشر من الإبل', 'سبع من الإبل'),
  question('في أي شهر يصوم المسلمون الفريضة؟', 'رمضان', 'شعبان', 'محرم', 'رجب'),
  question('كم عدد أشواط الطواف حول الكعبة؟', 'سبعة أشواط', 'ثلاثة أشواط', 'خمسة أشواط', 'تسعة أشواط'),
  question('ما الركن الأعظم في الحج؟', 'الوقوف بعرفة', 'رمي الجمرات', 'المبيت بمنى', 'الحلق'),
  question('ما حكم صلاة الجنازة؟', 'فرض كفاية', 'فرض عين', 'مندوبة', 'جائزة'),
]
const [MIDTERM, FINAL] = [QUESTIONS.slice(0, 4), QUESTIONS.slice(4)]

let admin: Account, teacher: Account
/** Full marks, fails, misses an exam, and the student of the other class with full marks */
let anas: Account, bilal: Account, jaber: Account, dawud: Account
let year: string

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(120_000)
  const person = (number: number, fullName: string, role?: 'ADMIN' | 'TEACHER') => ({ ...newPerson(testInfo, 24, number, role), fullName })
  admin = person(0, 'سليمان الخطيب', 'ADMIN')
  teacher = person(1, 'يوسف النجار', 'TEACHER')
  ;[anas, bilal, jaber, dawud] = ['أنس قاسم', 'بلال حداد', 'جابر منصور', 'داود شاهين'].map((name, i) => person(i + 2, name))
  await openSite(admin)
})
test.afterAll(closeSite)

test('admin prepares the year on an empty site', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    await look(page, 'admin-first-day')
    // Every section works before there is anything
    for (const card of await main(page).getByRole('listitem').getByRole('link').all()) {
      const href = (await card.getAttribute('href'))!
      await rest(page)
      const section = await page.context().newPage()
      await section.goto(href)
      await expect(heading(section)).toBeVisible()
      await look(section, `empty${href.replaceAll(/\W/g, '-')}`)
      await section.close()
    }

    year = await createYear(page, { start: inDays(0), end: inDays(290), firstEnd: inDays(100), secondStart: inDays(110) })
    await look(page, 'year')
    await createSubjects(page, [FIQH, TAFSIR])
    await look(page, 'subjects')
    await createClass(page, { name: MORNING, year, studyYear: 2, first: [FIQH], second: [TAFSIR] })
    await look(page, 'class')
    await createClass(page, { name: EVENING, year, studyYear: 2, first: [FIQH], shared: [FIQH] })
    await createAccounts(page, [teacher], 'TEACHER')
    await createAccounts(page, [anas, bilal, jaber, dawud], 'STUDENT')
    await look(page, 'account-created')
    for (const [name, people] of [[MORNING, [anas, bilal, jaber]], [EVENING, [dawud]]] as const) {
      await openClass(page, name)
      await addStudents(page, [...people])
    }
    await look(page, 'class-with-students')
    await openOffering(page, MORNING, FIQH)
    await assignTeacher(page, teacher)
    await look(page, 'offering')
    await uploadBook(page, FIQH)
    await look(page, 'book')
    await setHizb(page, 2, 'FIRST', '5 6')
    await look(page, 'hizb')
  })
})

test('lectures, attendance and the book', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    await openOffering(page, MORNING, FIQH)
    await planLectures(page, 4)
    await look(page, 'lectures')
  })
  await visit(browser, teacher, async (page) => {
    await look(page, 'teacher-home')
    await recordAttendance(page, FIQH, [bilal])
    await look(page, 'attendance')
    // The teacher sees the students of both classes, but no ID number
    await go(page, messages.academics.page.myOfferings, new RegExp(FIQH))
    for (const person of [anas, bilal, jaber, dawud]) await expect(main(page)).toContainText(person.fullName)
    expect(await page.content()).not.toContain(anas.idNumber.slice(-4))
    await look(page, 'teacher-offering')
  })
  await visit(browser, anas, async (page) => {
    await look(page, 'student-home')
    await go(page, l.page.mine)
    await expect(main(page).getByRole('heading', { name: FIQH })).not.toHaveCount(0)
    await look(page, 'student-lectures')
    await go(page, messages.books.myBooks)
    await look(page, 'student-books')
  })
})

test('questions, a demo exam and the midterm', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    await importQuestions(page, FIQH, QUESTIONS)
    await look(page, 'imported')
  })
  await visit(browser, teacher, async (page) => {
    await go(page, a.page.myOfferings, new RegExp(FIQH))
    await addDemo(page, 'تدريب على الطهارة')
    await pickQuestions(page, FINAL.slice(0, 2))
    await setExam(page, { from: 0, to: 180, minutes: 20 })
    await look(page, 'demo-draft')
    await publishExam(page)
    await look(page, 'demo-published')
    // The midterm: the teacher prepares it, and only admin publishes it
    await go(page, a.page.myOfferings, new RegExp(FIQH), e.type.MIDTERM)
    await look(page, 'teacher-midterm')
  })
  await visit(browser, admin, async (page) => {
    await openOffering(page, MORNING, FIQH)
    await openExam(page, e.type.MIDTERM)
    await pickQuestions(page, MIDTERM)
    await setExam(page, { from: 0, to: 180, minutes: 30 })
    await publishExam(page)
    await look(page, 'midterm-published')
  })
})
