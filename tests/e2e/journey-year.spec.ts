import { expect, test } from '@playwright/test'
import { fillText, semesterRecitationResult } from '../../src/lib/i18n'
import { messages, type Account } from './accounts'
import { newPerson } from './db'
import { closeSite, JOURNEY_URL, look, neverSends, openSite, rest, timePasses, visit } from './journey-site'
import {
  acceptRequest, addDemo, addStudents, answer, assignTeacher, button, createAccounts, createClass, createSubjects, createYear,
  enterActivities, enterGrade, follow, go, gradeCard, handIn, heading, importQuestions, inDays, linkTo, main, openClass,
  openExam, openOffering, pickQuestions, placeStudent, planLectures, practise, publishExam, recite, reciteForYear3,
  recordAttendance, recordResult, releaseGrades, requestMakeup, rightly, setExam, setHizb, setNextClass, startExam, takeExam,
  uploadBook, wrongly, type Question,
} from './journey-steps'

// Journey 1: one academic year from the empty site to the next year, as admin, teacher and students live it

test.describe.configure({ mode: 'serial', timeout: 180_000 })
test.use({ baseURL: JOURNEY_URL, actionTimeout: 15_000 })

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
const midtermCard = new RegExp(e.type.MIDTERM)
const TAFSIR_QUESTIONS = [
  question('كم عدد سور القرآن الكريم؟', 'مئة وأربع عشرة سورة', 'مئة سورة', 'مئة وعشرون سورة', 'تسعون سورة'),
  question('ما أطول سورة في القرآن الكريم؟', 'سورة البقرة', 'سورة النساء', 'سورة الأعراف', 'سورة يونس'),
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

    year = await createYear(page, { start: inDays(0), end: inDays(366), firstEnd: inDays(100), secondStart: inDays(110) })
    await look(page, 'year')
    await createSubjects(page, [FIQH, TAFSIR])
    await look(page, 'subjects')
    await createClass(page, { name: MORNING, year, studyYear: 2, first: [FIQH], second: [TAFSIR] })
    await look(page, 'class')
    await createClass(page, { name: EVENING, year, studyYear: 2, first: [FIQH], second: [TAFSIR], shared: [FIQH, TAFSIR] })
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

test('questions, practice, a demo exam and the midterm', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    await importQuestions(page, FIQH, QUESTIONS)
    await look(page, 'imported')
  })
  // Practice works before there is an exam
  await visit(browser, anas, async (page) => {
    await practise(page, FIQH, QUESTIONS, 5)
    await expect(page.getByText('نتيجتك: 5 من 5')).toBeVisible()
    await look(page, 'practice-result')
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

/** What a student must not get before the results: the mark on the right answer, and the other students */
const SECRET = [t.correctOne, 'correctKey', 'correctOne']
const others = (who: Account) => [anas, bilal, jaber, dawud].filter((one) => one !== who).map((one) => one.fullName)
const midterm = new RegExp(`${e.type.MIDTERM}.*${FIQH}`)

test('the day of the midterm: one misses it, and nobody sees a result', async ({ browser }) => {
  await visit(browser, anas, async (page) => {
    await go(page, t.listTitle)
    await look(page, 'student-exams')
    await takeExam(page, /تدريب على الطهارة/, QUESTIONS, rightly)
    await look(page, 'demo-sent')
    await go(page, t.listTitle, midterm)
    await look(page, 'exam-before-start')
    await startExam(page)
    await look(page, 'exam-running')
    await answer(page, QUESTIONS, rightly)
    await handIn(page)
    await look(page, 'exam-sent')
    const exam = new URL(page.url()).pathname
    // The subject has an open exam, so there is no practice
    await go(page, messages.practice.title)
    await expect(main(page)).toContainText(`لديك امتحان مفتوح في هذه المادة: ${e.type.MIDTERM}`)
    await expect(button(page, `${messages.practice.action.new}: ${FIQH}`)).toHaveCount(0)
    await look(page, 'practice-closed')
    await go(page, g.title)
    await look(page, 'grades-empty')
    await neverSends(page, [exam, '/student/grades', '/student/exams', '/student/practice'], [...SECRET, ...others(anas)])
  })
  await visit(browser, bilal, (page) => takeExam(page, midterm, QUESTIONS, wrongly))
  await visit(browser, dawud, (page) => takeExam(page, midterm, QUESTIONS, rightly))
  await visit(browser, teacher, async (page) => {
    await go(page, messages.exams.title, midtermCard)
    await look(page, 'teacher-midterm-taken')
  })
})

test('the makeup exam: a request, the answer of admin, and the exam', async ({ browser }) => {
  // The exam ended 21 hours ago
  await timePasses(1)
  await visit(browser, anas, async (page) => {
    await go(page, t.listTitle, midterm)
    await expect(page.getByText(t.correctOne)).toHaveCount(0)
    await look(page, 'midterm-ended-no-result')
    await go(page, t.listTitle, /تدريب على الطهارة/)
    await expect(page.getByRole('heading', { name: fillText(t.points, { points: 2, total: 2 }) })).toBeVisible()
    await go(page, l.page.attendance)
    await expect(main(page)).toContainText(fillText(l.studentTotals, { present: 1, late: 0, absent: 0 }))
    await look(page, 'student-attendance')
  })
  await visit(browser, jaber, async (page) => {
    await go(page, t.listTitle, midterm)
    await look(page, 'missed-exam')
    await requestMakeup(page, 'كنت مريضًا يوم الامتحان')
    await look(page, 'request-sent')
  })
  await visit(browser, admin, async (page) => {
    await look(page, 'admin-with-request')
    await go(page, new RegExp(messages.makeups.requestsTitle))
    await acceptRequest(page, jaber, 120)
    await expect(page.getByRole('article', { name: jaber.fullName }).getByText(messages.makeups.state.ACCEPTED)).toBeVisible()
    await look(page, 'request-accepted')
    await go(page, messages.readyResults.title)
    await look(page, 'ready-results-too-early')
  })
  await visit(browser, bilal, async (page) => {
    await go(page, t.listTitle, midterm)
    await neverSends(page, [new URL(page.url()).pathname], [...SECRET, jaber.fullName])
  })
  await visit(browser, jaber, async (page) => {
    await go(page, t.listTitle)
    await look(page, 'makeup-in-list')
    // One mistake: the first question
    await takeExam(page, midterm, QUESTIONS, (question) => (question === MIDTERM[0] ? wrongly : rightly)(question))
    await look(page, 'makeup-sent')
  })
})

test('the results of the midterm, and the names of admin for the group of each class', async ({ browser }) => {
  await timePasses(1)
  await visit(browser, admin, async (page) => {
    await go(page, messages.readyResults.title)
    await look(page, 'ready-results')
    for (const [name, right, wrong] of [[MORNING, anas, [bilal, jaber, dawud]], [EVENING, dawud, [anas, bilal, jaber]]] as const) {
      const card = main(page).getByRole('listitem').filter({ hasText: name })
      await card.getByText(messages.readyResults.openFull).click()
      const message = card.locator('p[dir="rtl"]')
      await expect(message).toContainText(`1. ${right.fullName}`)
      for (const person of wrong) await expect(message).not.toContainText(person.fullName)
    }
    await look(page, 'ready-results-open')
  })
  for (const [who, points] of [[anas, 4], [bilal, 0], [jaber, 3]] as const) {
    await visit(browser, who, async (page) => {
      await go(page, t.listTitle, midterm)
      await expect(page.getByRole('heading', { name: fillText(t.points, { points, total: 4 }) })).toBeVisible()
      await expect(page.getByText(t.correctOne)).toHaveCount(4)
      await look(page, `result-${points}`)
      await go(page, g.title)
      await expect(gradeCard(page, FIQH)).toContainText(`${points * 10} من 40`)
      await look(page, `grades-${points}`)
      await neverSends(page, ['/student/grades'], others(who))
    })
  }
})

const final = new RegExp(`${e.type.FINAL}.*${FIQH}`)

test('the final exam, activities, recitation and the release of the grades', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    await openOffering(page, MORNING, FIQH)
    await openExam(page, e.type.FINAL)
    await pickQuestions(page, FINAL)
    await setExam(page, { from: 0, to: 180, minutes: 60 })
    await publishExam(page)
  })
  for (const [who, choose] of [[anas, rightly], [bilal, wrongly], [jaber, rightly], [dawud, rightly]] as const) {
    await visit(browser, who, (page) => takeExam(page, final, QUESTIONS, choose))
  }
  await timePasses(2)
  await visit(browser, teacher, async (page) => {
    await go(page, a.page.myOfferings, new RegExp(FIQH))
    await enterActivities(page, { [anas.fullName]: '20', [bilal.fullName]: '10', [jaber.fullName]: '15', [dawud.fullName]: '18.5' })
    await look(page, 'activities')
    await go(page, a.page.myOfferings, new RegExp(FIQH))
    await recite(page, MORNING, [anas, jaber], [bilal])
    await look(page, 'recitation')
    await go(page, a.page.myOfferings, new RegExp(FIQH))
    await recite(page, EVENING, [dawud])
  })
  await visit(browser, anas, async (page) => {
    await go(page, g.title)
    await look(page, 'grades-before-release')
    await expect(gradeCard(page, FIQH)).not.toContainText(g.passed)
  })
  await visit(browser, admin, async (page) => {
    await look(page, 'admin-before-release')
    await go(page, new RegExp(g.release))
    await look(page, 'release')
    await releaseGrades(page, [FIQH])
    // The year goes on, so there is nothing to tell about it
    await expect(page.getByText(g.yearSummary)).toHaveCount(0)
    await look(page, 'released')
    await openOffering(page, MORNING, FIQH)
    await look(page, 'offering-released')
  })
  for (const [who, grade, result, recited] of [
    [anas, '100', g.passed, 'PASSED'], [bilal, '10', g.failed, 'NOT_PASSED'], [jaber, '85', g.passed, 'PASSED'], [dawud, '98.5', g.passed, 'PASSED'],
  ] as const) {
    await visit(browser, who, async (page) => {
      await go(page, g.title)
      await expect(gradeCard(page, FIQH)).toContainText(`${g.subjectGrade}: ${grade}${result}`)
      await expect(main(page)).toContainText(semesterRecitationResult([5, 6], recited))
      await look(page, `final-grade-${grade}`)
      await neverSends(page, ['/student/grades', '/student/dashboard', '/student/classes', '/student/subjects'], others(who))
    })
  }
})

const HADITH = 'الحديث'
const [THIRD_MORNING, THIRD_EVENING, SECOND_AGAIN] = ['السنة الثالثة صباحي', 'السنة الثالثة مسائي', 'السنة الثانية الجديدة']
let nextYear: string

test('semester 2 in short', async ({ browser }) => {
  // The new semester began two days ago
  await timePasses(108)
  await visit(browser, admin, async (page) => {
    await look(page, 'admin-semester-2')
    await setHizb(page, 2, 'SECOND', '7 8')
    await importQuestions(page, TAFSIR, TAFSIR_QUESTIONS)
    await openOffering(page, MORNING, TAFSIR)
    await assignTeacher(page, teacher)
    await openExam(page, e.type.FINAL)
    await pickQuestions(page, TAFSIR_QUESTIONS)
    await setExam(page, { from: 0, to: 180, minutes: 60 })
    await publishExam(page)
    // The midterm was on paper
    await openOffering(page, MORNING, TAFSIR)
    for (const [who, grade] of [[anas, '39'], [bilal, '10'], [jaber, '30.25'], [dawud, '40']] as const) {
      await enterGrade(page, who, e.type.MIDTERM, grade)
    }
    await look(page, 'offering-with-hand-grades')
  })
  for (const who of [anas, jaber, dawud]) {
    await visit(browser, who, (page) => takeExam(page, new RegExp(`${e.type.FINAL}.*${TAFSIR}`), TAFSIR_QUESTIONS, rightly))
  }
  await timePasses(2)
  await visit(browser, teacher, async (page) => {
    await go(page, a.page.myOfferings, new RegExp(TAFSIR))
    await enterActivities(page, { [anas.fullName]: '20', [bilal.fullName]: '10', [jaber.fullName]: '15', [dawud.fullName]: '18' })
    // أنس recites for year 3, and the others do not yet
    await go(page, a.page.myOfferings, new RegExp(TAFSIR))
    await follow(main(page).getByRole('listitem').filter({ hasText: anas.fullName }).getByRole('link', { name: new RegExp(a.pages.recitationLink) }).first())
    await look(page, 'teacher-year-3-recitation')
    await reciteForYear3(page)
  })
})

test('the next year, the year results and the move', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    nextYear = await createYear(page, { start: inDays(256), end: inDays(622), firstEnd: inDays(356), secondStart: inDays(366) })
    await createSubjects(page, [HADITH])
    await createClass(page, { name: THIRD_MORNING, year: nextYear, studyYear: 3, first: [HADITH] })
    await createClass(page, { name: THIRD_EVENING, year: nextYear, studyYear: 3, first: [HADITH], shared: [HADITH] })
    await createClass(page, { name: SECOND_AGAIN, year: nextYear, studyYear: 2, first: [FIQH], second: [TAFSIR] })
    await openClass(page, MORNING, year)
    await setNextClass(page, THIRD_MORNING)
    await look(page, 'next-class')
    // The draft of the midterm that was on paper is still there
    await releaseGrades(page, [TAFSIR], [fillText(messages.warning.W56, { exam: e.type.MIDTERM })])
    // What happened to the four students, with the ways to the lists
    await expect(page.getByRole('heading', { name: g.yearSummary })).toBeInViewport()
    for (const [text, count] of [
      [g.movedUp, 1], [g.waitForClass, 2], [`${a.waiting.recitation}: {count}`, 2], [`${a.waiting.nextClass}: {count}`, 1],
      [g.waitForDecision, 1], [`${g.failedSome}: {count}`, 1],
    ] as const) await expect(page.getByText(fillText(text, { count }), { exact: true })).toBeVisible()
    for (const name of [new RegExp(THIRD_MORNING), a.page.waiting, g.decisionsTitle]) await expect(linkTo(page, name)).toBeVisible()
    await expect(page.getByText(messages.readyResults.noneFound)).toHaveCount(0)
    await look(page, 'released-year')
    await go(page)
    // At the top of the page, and on the card
    await expect(linkTo(page, new RegExp(a.page.waiting))).toHaveText(`${a.page.waiting}${messages.dashboard.waitingList} 2`)
    await expect(main(page).getByRole('link', { name: new RegExp(a.page.waiting) }).last())
      .toContainText(fillText(a.new.waitingCount, { count: 2 }))
    await look(page, 'admin-after-year')
    await go(page, new RegExp(a.page.waiting))
    await look(page, 'waiting')
    await expect(main(page)).toContainText(jaber.fullName)
    await expect(main(page)).toContainText(dawud.fullName)
    // Named once for each of them, as a reason and not as a warning too
    await expect(main(page).getByText(a.waiting.recitation)).toHaveCount(2)
    await expect(main(page)).not.toContainText(messages.warning.W11)
    await expect(main(page), 'moved by himself').not.toContainText(anas.fullName)
    await go(page, new RegExp(g.decisionsTitle))
    await look(page, 'decisions')
    await expect(main(page)).toContainText(bilal.fullName)
    // The academy lets بلال take the year again
    await follow(linkTo(page, g.recordResult))
    await look(page, 'year-results')
    await recordResult(page, bilal, 'STAYED', ['لم ينتهِ الفصل الثاني بعد'])
    await placeStudent(page, bilal, SECOND_AGAIN, { repeats: [[FIQH, SECOND_AGAIN], [TAFSIR, SECOND_AGAIN]] })
    await follow(linkTo(page, a.pages.toRecord))
    await look(page, 'record-again')
    // داود recites with admin, and then only the next class is missing
    await openClass(page, EVENING, year)
    await follow(linkTo(page, a.pages.record))
    await reciteForYear3(page)
    await look(page, 'record-recited')
    await openClass(page, EVENING, year)
    await setNextClass(page, THIRD_EVENING)
  })
  await visit(browser, teacher, async (page) => {
    await go(page, a.page.myOfferings, new RegExp(TAFSIR))
    await follow(main(page).getByRole('listitem').filter({ hasText: jaber.fullName }).getByRole('link', { name: new RegExp(a.pages.recitationLink) }).first())
    await reciteForYear3(page)
  })
  await visit(browser, admin, async (page) => {
    await go(page, new RegExp(a.page.waiting))
    await expect(main(page)).toContainText(a.new.noWaiting)
    await openClass(page, THIRD_MORNING, nextYear)
    await look(page, 'new-class')
    await expect(main(page)).toContainText(anas.fullName)
    await expect(main(page)).toContainText(jaber.fullName)
    await expect(main(page)).not.toContainText(dawud.fullName)
  })
})

test('the students in the new year', async ({ browser }) => {
  await visit(browser, anas, async (page) => {
    await go(page, a.page.myClasses)
    await look(page, 'classes-before-new-year')
  })
  // Two days after the new year began
  await timePasses(258)
  for (const [who, name, old, subject] of [
    [anas, THIRD_MORNING, MORNING, HADITH], [jaber, THIRD_MORNING, MORNING, HADITH],
    [dawud, THIRD_EVENING, EVENING, HADITH], [bilal, SECOND_AGAIN, MORNING, FIQH],
  ] as const) {
    await visit(browser, who, async (page) => {
      await go(page, a.page.myClasses)
      await expect(linkTo(page, new RegExp(name))).toContainText(a.status.CURRENT)
      await expect(linkTo(page, new RegExp(old))).toContainText(a.status[who === bilal ? 'STAYED' : 'PASSED'])
      await look(page, 'classes-new-year')
      await go(page, a.page.mySubjects)
      await expect(main(page)).toContainText(subject)
      await look(page, 'subjects-new-year')
      await go(page, g.title)
      await look(page, 'grades-new-year')
      await neverSends(page, ['/student/grades', '/student/classes'], others(who))
    })
  }
  await visit(browser, teacher, async (page) => {
    await go(page, a.page.myOfferings)
    await look(page, 'teacher-new-year')
  })
})
