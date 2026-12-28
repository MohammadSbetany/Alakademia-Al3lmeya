import { expect, test } from '@playwright/test'
import { fillText } from '../../src/lib/i18n'
import { messages, type Account } from './accounts'
import { newPerson } from './db'
import { closeSite, JOURNEY_URL, look, neverSends, openSite, timePasses, visit } from './journey-site'
import {
  addStudents, assignTeacher, createAccounts, createClass, createSubjects, createYear, enterActivities, enterGrade, follow, go,
  gradeCard, importQuestions, inDays, linkTo, main, openClass, openExam, openOffering, pickQuestions, placeStudent, publishExam,
  recordResult, releaseGrades, rightly, setExam, takeExam, type Question,
} from './journey-steps'

// Journey 2: a student fails a subject, moves up with it, and takes it again beside the subjects of the next study year

test.describe.configure({ mode: 'serial', timeout: 180_000 })
test.use({ baseURL: JOURNEY_URL, actionTimeout: 15_000 })

const a = messages.academics
const e = messages.exams
const g = messages.grades
const w = messages.warning

const [FIQH, SIRA] = ['الفقه', 'السيرة النبوية']
const YEAR_2 = ['أصول التفسير', 'مصطلح الحديث', 'النحو']
const [FIRST, SECOND, FIRST_NEW] = ['السنة الأولى', 'السنة الثانية أ', 'السنة الأولى الجديدة']
const QUESTIONS: Question[] = [
  { text: 'كم عدد ركعات صلاة الفجر المفروضة؟', right: 'ركعتان', wrong: ['ثلاث ركعات', 'أربع ركعات', 'ركعة واحدة'] },
  { text: 'كم عدد ركعات صلاة المغرب المفروضة؟', right: 'ثلاث', wrong: ['اثنتان', 'أربع', 'خمس'] },
]

let admin: Account, teacher: Account
/** Fails, passes everything, and is new in the first year */
let samer: Account, layla: Account, nour: Account
let [year, nextYear] = ['', '']

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(120_000)
  const person = (number: number, fullName: string, role?: 'ADMIN' | 'TEACHER') => ({ ...newPerson(testInfo, 25, number, role), fullName })
  admin = person(0, 'سليمان الخطيب', 'ADMIN')
  teacher = person(1, 'يوسف النجار', 'TEACHER')
  ;[samer, layla, nour] = ['سامر عواد', 'ليلى حمدان', 'نور الدين صالح'].map((name, i) => person(i + 2, name))
  await openSite(admin)
})
test.afterAll(closeSite)

test('the first year ends, and one subject is failed', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    year = await createYear(page, { start: inDays(0), end: inDays(366), firstEnd: inDays(150), secondStart: inDays(160) })
    nextYear = await createYear(page, { start: inDays(370), end: inDays(736), firstEnd: inDays(520), secondStart: inDays(530) })
    await createSubjects(page, [FIQH, SIRA, ...YEAR_2])
    await createClass(page, { name: FIRST, year, studyYear: 1, first: [FIQH], second: [SIRA] })
    await createClass(page, { name: SECOND, year: nextYear, studyYear: 2, first: YEAR_2 })
    await createClass(page, { name: FIRST_NEW, year: nextYear, studyYear: 1, first: [FIQH] })
    await createAccounts(page, [teacher], 'TEACHER')
    await createAccounts(page, [samer, layla, nour], 'STUDENT')
    await openClass(page, FIRST, year)
    await addStudents(page, [samer, layla])
    await openClass(page, FIRST_NEW, nextYear)
    await addStudents(page, [nour])
    for (const [name, subject, of] of [[FIRST, FIQH, year], [FIRST, SIRA, year], [FIRST_NEW, FIQH, nextYear]]) {
      await openOffering(page, name, subject, of)
      await assignTeacher(page, teacher)
    }
  })
  // The whole year is over, and the next one has not begun
  await timePasses(368)
  await visit(browser, admin, async (page) => {
    for (const [subject, grades] of [[FIQH, ['10', '20', '10']], [SIRA, ['36', '36', '18']]] as const) {
      await openOffering(page, FIRST, subject, year)
      for (const [index, part] of [e.type.MIDTERM, e.type.FINAL, g.activities].entries()) {
        await enterGrade(page, samer, part, grades[index])
        await enterGrade(page, layla, part, part === g.activities ? '19' : '38')
      }
    }
    await releaseGrades(page, [FIQH, SIRA], [fillText(w.W56, { exam: e.type.MIDTERM }), fillText(w.W56, { exam: e.type.FINAL })])
    await go(page, new RegExp(g.decisionsTitle))
    await expect(main(page)).toContainText(samer.fullName)
    await expect(main(page)).not.toContainText(layla.fullName)
    await look(page, 'decisions')
    // The academy lets سامر move up, and take the subject again
    await follow(linkTo(page, g.recordResult))
    await recordResult(page, samer, 'PASSED')
    await placeStudent(page, samer, SECOND, { repeats: [[FIQH, FIRST_NEW]], warnings: [fillText(w.W1, { count: 4 })] })
    await follow(linkTo(page, a.pages.toRecord))
    await look(page, 'record')
    await placeStudent(page, layla, SECOND)
  })
})

test('the failed subject again, with students of another class', async ({ browser }) => {
  // The third day of the new year
  await timePasses(4)
  await visit(browser, samer, async (page) => {
    await go(page, a.page.mySubjects)
    for (const subject of [FIQH, ...YEAR_2]) await expect(main(page)).toContainText(subject)
    await expect(main(page)).toContainText(`${a.repeat} · ${fillText(a.pages.counted, { studyYear: a.studyYear[1] })}`)
    await look(page, 'student-subjects')
    await go(page, a.page.myClasses)
    await look(page, 'student-classes')
  })
  await visit(browser, admin, async (page) => {
    await importQuestions(page, FIQH, QUESTIONS)
    await openOffering(page, FIRST_NEW, FIQH, nextYear)
    await openExam(page, e.type.MIDTERM)
    await pickQuestions(page, QUESTIONS)
    await setExam(page, { from: 0, to: 180, minutes: 30 })
    await publishExam(page)
  })
  for (const who of [samer, nour]) {
    await visit(browser, who, (page) => takeExam(page, new RegExp(e.type.MIDTERM), QUESTIONS, rightly))
  }
  await timePasses(2)
  await visit(browser, teacher, async (page) => {
    await go(page, a.page.myOfferings)
    await follow(main(page).getByRole('link').filter({ hasText: FIRST_NEW }).first())
    // The teacher sees that سامر is there, and nothing about the first time
    await expect(main(page)).toContainText(samer.fullName)
    await look(page, 'teacher-offering')
    await enterActivities(page, { [samer.fullName]: '16', [nour.fullName]: '12' })
  })
  await visit(browser, admin, async (page) => {
    await go(page, messages.readyResults.title)
    await page.getByText(messages.readyResults.openFull).first().click()
    await look(page, 'ready-results')
    const message = main(page).locator('p[dir="rtl"]').filter({ hasText: FIRST_NEW })
    await expect(message).toContainText(samer.fullName)
    await expect(message).toContainText(nour.fullName)
    await openOffering(page, FIRST_NEW, FIQH, nextYear)
    await enterGrade(page, samer, e.type.FINAL, '30')
    await releaseGrades(page, [FIQH], [w.W47.slice(0, 30)])
  })
  await visit(browser, samer, async (page) => {
    await go(page, g.title)
    await look(page, 'student-grades')
    const card = gradeCard(page, FIQH)
    // 40 + 30 + 16, and the first time stays readable as an earlier result
    await expect(card).toContainText(`${g.subjectGrade}: 86${g.passed}`)
    await expect(card).toContainText(g.earlier)
    // (86 + 90) / 2, in the first year and not in the second
    const firstYear = main(page).locator('section').filter({ has: page.getByRole('heading', { level: 2, name: a.studyYear[1], exact: true }) })
    await expect(firstYear).toContainText(`${g.yearGrade}: 88`)
    await neverSends(page, ['/student/grades'], [layla.fullName, nour.fullName])
  })
})
