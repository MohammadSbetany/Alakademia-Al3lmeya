import { expect, test } from '@playwright/test'
import { fillText } from '../../src/lib/i18n'
import { messages, submitLogin, type Account } from './accounts'
import { newPerson } from './db'
import { closeSite, JOURNEY_URL, look, neverSends, openSite, timePasses, visit } from './journey-site'
import {
  addStudents, answer, assignTeacher, button, continueAfter, createAccounts, createClass, createSubjects, createYear, dialog,
  enterActivities, enterGrade, follow, go, gradeCard, handIn, importQuestions, inDays, inDialog, linkTo, main, openClass, openExam,
  openOffering, pickQuestions, press, publishExam, releaseGrades, setExam, startExam, takeExam, type Question,
} from './journey-steps'
import { ready } from './lecture-checks'

// Journey 3: what admin has to repair during a year, and what the students see of it

test.describe.configure({ mode: 'serial', timeout: 180_000 })
test.use({ baseURL: JOURNEY_URL, actionTimeout: 15_000 })

const a = messages.academics
const c = messages.accounts
const e = messages.exams
const t = messages.examTaking
const g = messages.grades
const w = messages.warning

const FIQH = 'الفقه'
const [CLASS_A, CLASS_B] = ['السنة الأولى أ', 'السنة الأولى ب']
const FASTING: Question = { text: 'ما حكم صيام شهر رمضان؟', right: 'فرض', wrong: ['سنة', 'مكروه', 'مباح'] }
/** The file of the teacher has the wrong letter: the first option is the correct one */
const EID: Question = { text: 'كم ركعة صلاة العيد؟', right: 'أربع ركعات', wrong: ['ركعتان', 'ثلاث ركعات', 'ست ركعات'] }
const QUESTIONS = [FASTING, EID]

let admin: Account, teacherA: Account, teacherB: Account
/** In the wrong class, moves to the other class, is deactivated in the exam, and gets another grade after the release */
let khaled: Account, huda: Account, omar: Account, reem: Account
let year = ''

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(120_000)
  const person = (number: number, fullName: string, role?: 'ADMIN' | 'TEACHER') => ({ ...newPerson(testInfo, 26, number, role), fullName })
  admin = person(0, 'سليمان الخطيب', 'ADMIN')
  ;[teacherA, teacherB] = [person(1, 'يوسف النجار', 'TEACHER'), person(2, 'منير الأشقر', 'TEACHER')]
  ;[khaled, huda, omar, reem] = ['خالد ربيع', 'هدى سالم', 'عمر ناصر', 'ريم عابد'].map((name, i) => person(i + 3, name))
  await openSite(admin)
})
test.afterAll(closeSite)

const teacherOffering = (className: string) => async (page: Parameters<typeof go>[0]) => {
  await go(page, a.page.myOfferings)
  await follow(main(page).getByRole('link').filter({ hasText: className }).first())
}

test('a student in the wrong class', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    year = await createYear(page, { start: inDays(0), end: inDays(366), firstEnd: inDays(150), secondStart: inDays(160) })
    await createSubjects(page, [FIQH])
    for (const name of [CLASS_A, CLASS_B]) await createClass(page, { name, year, studyYear: 1, first: [FIQH] })
    await createAccounts(page, [teacherA, teacherB], 'TEACHER')
    await createAccounts(page, [khaled, huda, omar, reem], 'STUDENT')
    for (const [name, teacher] of [[CLASS_A, teacherA], [CLASS_B, teacherB]] as const) {
      await openOffering(page, name, FIQH)
      await assignTeacher(page, teacher)
    }
    await openClass(page, CLASS_A)
    await addStudents(page, [khaled, huda, omar, reem])
  })
  await visit(browser, khaled, async (page) => {
    await go(page, a.page.myClasses)
    await expect(main(page)).toContainText(CLASS_A)
  })
  await visit(browser, admin, async (page) => {
    await openClass(page, CLASS_A)
    await press(button(page, fillText(a.pages.actionsFor, { action: a.action.menu, name: `${khaled.fullName} (${CLASS_A})` })))
    await page.getByRole('menuitem', { name: a.action.mistake }).click()
    // The list has many students, and the dialog hides which one was tapped
    await expect(dialog(page)).toContainText(`${khaled.fullName} (${CLASS_A})`)
    await look(page, 'mistake-question')
    await inDialog(page, a.action.mistake).click()
    await expect(dialog(page)).toBeHidden()
    await look(page, 'mistake-done')
    await openClass(page, CLASS_B)
    await addStudents(page, [khaled])
  })
  await visit(browser, khaled, async (page) => {
    await go(page, a.page.myClasses)
    await look(page, 'classes-after-mistake')
    await expect(main(page)).toContainText(CLASS_B)
    await neverSends(page, ['/student/classes', '/student/subjects', '/student/grades'], [CLASS_A])
  })
  await visit(browser, teacherA, async (page) => {
    await teacherOffering(CLASS_A)(page)
    await expect(main(page)).toContainText(huda.fullName)
    await neverSends(page, [new URL(page.url()).pathname], [khaled.fullName])
  })
})

test('an account is deactivated in the middle of an exam', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    await importQuestions(page, FIQH, QUESTIONS)
    await openOffering(page, CLASS_A, FIQH)
    await openExam(page, e.type.MIDTERM)
    await pickQuestions(page, QUESTIONS)
    await setExam(page, { from: 0, to: 180, minutes: 90 })
    await publishExam(page)
  })
  // The exam is not for the class of خالد
  await visit(browser, khaled, async (page) => {
    await go(page, t.listTitle)
    await expect(main(page)).toContainText(t.none)
  })
  await visit(browser, omar, async (page) => {
    await go(page, t.listTitle, new RegExp(e.type.MIDTERM))
    await startExam(page)
    await page.getByRole('radio', { name: new RegExp(FASTING.right) }).check()
    await expect(page.locator('[data-save-state]')).toHaveText(`✓ ${t.saved}`)

    await visit(browser, admin, async (own) => {
      await go(own, c.title)
      await press(button(own, `${c.deactivate.open}: ${omar.fullName}`))
      await inDialog(own, c.deactivate.open).click()
      await expect(own.getByText(`${c.deactivate.done} ${omar.fullName}`)).toBeVisible()
      await openOffering(own, CLASS_A, FIQH)
      await openExam(own, e.type.MIDTERM)
      const card = own.getByRole('listitem').filter({ has: own.getByRole('heading', { name: omar.fullName }) })
      await expect(card).toContainText(messages.examsNew.inactive)
      await expect(card).toContainText(messages.examTakingNew.runsInactive)
      await look(own, 'exam-with-deactivated')
    })

    await button(page, t.next).click()
    await page.getByRole('radio', { name: new RegExp(EID.right) }).check()
    await page.waitForTimeout(3_000)
    await look(page, 'deactivated-in-exam')
    await page.goto('/login')
    await submitLogin(page, omar)
    await expect(page.getByRole('alert').filter({ hasText: messages.auth.accountInactive })).toBeVisible()
    await look(page, 'login-refused')

    await visit(browser, admin, async (own) => {
      await go(own, c.title)
      await press(button(own, `${c.reactivate.open}: ${omar.fullName}`))
      await inDialog(own, c.reactivate.open).click()
      await expect(own.getByText(`${c.reactivate.done} ${omar.fullName}`)).toBeVisible()
    })
    await submitLogin(page, omar)
    await expect(page).toHaveURL(/\/student\/dashboard/)
    await look(page, 'back-in')
    await page.getByRole('link', { name: new RegExp(t.resume) }).click()
    await expect(page.getByRole('radio', { name: new RegExp(FASTING.right) })).toBeChecked()
    await look(page, 'exam-again')
    // The second answer waited on the phone, and arrives now
    await answer(page, QUESTIONS, () => null)
    await handIn(page)
  })
  await visit(browser, huda, (page) => takeExam(page, new RegExp(e.type.MIDTERM), QUESTIONS, (q) => (q === FASTING ? q.right : q.wrong[0])))
  await visit(browser, reem, (page) => takeExam(page, new RegExp(e.type.MIDTERM), QUESTIONS, (q) => q.right))
})

test('a transfer in the middle of the semester', async ({ browser }) => {
  await timePasses(40)
  await visit(browser, admin, async (page) => {
    await openClass(page, CLASS_A)
    const card = main(page).getByRole('listitem').filter({ hasText: huda.fullName })
    await press(card.getByRole('button', { name: new RegExp(`^${a.action.menu}`) }).first())
    await follow(card.getByRole('menuitem', { name: a.new.transfer }))
    const show = button(page, a.pages.showPlan)
    await ready(show)
    const choice = page.getByLabel(a.pages.targetClass)
    await choice.selectOption((await choice.locator('option').filter({ hasText: CLASS_B }).getAttribute('value'))!)
    await show.click()
    await expect(button(page, a.new.transfer)).toBeVisible()
    // Both classes have الفقه, so it goes on with its grades, and is named only once
    await expect(main(page).getByText(FIQH)).toHaveCount(1)
    await expect(page.getByRole('heading', { name: a.new.continues }).locator('..')).toContainText(`${FIQH} · ${a.semester.FIRST}`)
    await expect(page.getByText(a.new.continuesNote)).toBeVisible()
    await look(page, 'transfer-plan')
    await button(page, a.new.transfer).click()
    await expect(page.getByText(a.pages.transferDone)).toBeVisible()
  })
  await visit(browser, huda, async (page) => {
    await go(page, a.page.myClasses)
    await look(page, 'classes-after-transfer')
    await go(page, g.title)
    await look(page, 'grades-after-transfer')
    await expect(gradeCard(page, FIQH)).toContainText('20 من 40')
  })
  await visit(browser, teacherB, async (page) => {
    await teacherOffering(CLASS_B)(page)
    await look(page, 'teacher-b')
    await expect(main(page)).toContainText(huda.fullName)
    await enterActivities(page, { [huda.fullName]: '12', [khaled.fullName]: '14' })
  })
  await visit(browser, teacherA, async (page) => {
    await teacherOffering(CLASS_A)(page)
    await look(page, 'teacher-a')
    await enterActivities(page, { [omar.fullName]: '10', [reem.fullName]: '15' })
  })
})

test('a question is corrected and a grade is changed after the release', async ({ browser }) => {
  await visit(browser, admin, async (page) => {
    await openOffering(page, CLASS_A, FIQH)
    await enterGrade(page, omar, e.type.FINAL, '20')
    await enterGrade(page, reem, e.type.FINAL, '30')
    await releaseGrades(page, [FIQH], [fillText(w.W56, { exam: e.type.FINAL })])
  })
  await visit(browser, reem, async (page) => {
    await go(page, g.title)
    await expect(gradeCard(page, FIQH)).toContainText(`${g.subjectGrade}: 85${g.passed}`)
  })
  // A grade by hand after the release
  await visit(browser, admin, async (page) => {
    await openOffering(page, CLASS_A, FIQH)
    await enterGrade(page, reem, e.type.MIDTERM, '38', [fillText(w.W49, { count: 1 })])
    await follow(linkTo(page, reem.fullName))
    await look(page, 'changed-by-hand')
  })
  await visit(browser, reem, async (page) => {
    await go(page, g.title)
    await expect(gradeCard(page, FIQH)).toContainText(`${g.subjectGrade}: 83${g.passed}`)
  })
  await visit(browser, admin, async (page) => {
    await openOffering(page, CLASS_A, FIQH)
    await openExam(page, e.type.MIDTERM)
    await press(button(page, `${e.action.correct}: السؤال 2`))
    await page.getByRole('radio', { name: `${messages.examsNew.correctAnswer}: أ` }).check()
    await page.locator('form').filter({ has: page.getByLabel(messages.examsNew.questionText) }).getByRole('button', { name: messages.ui.save, exact: true }).click()
    await expect(dialog(page)).toBeVisible()
    await look(page, 'correction-warning')
    // The students are below the edge of the dialog, and a shadow there says that it goes on
    await expect(dialog(page).locator('[id]').filter({ hasText: huda.fullName }).last()).toHaveCSS('background-attachment', /local/)
    // هدى is in the other class now, and has the grade there
    await continueAfter(page, huda.fullName, omar.fullName, fillText(w.W49, { count: 2 }), fillText(w.W50, { count: 1 }))
    await expect(page.getByText(messages.questionBankNew.saved)).toBeVisible()
    await go(page)
    await look(page, 'admin-after-correction')
    // The grade by hand stays until admin decides
    await go(page, new RegExp(g.pendingTitle))
    await look(page, 'pending')
    await press(button(page, new RegExp(`^${g.keepGrade}.*${reem.fullName}`)))
    await expect(page.getByText(g.decisionSaved)).toBeVisible()
    await expect(main(page)).not.toContainText(reem.fullName)
  })
  for (const [who, text] of [[omar, `${g.subjectGrade}: 50${g.failed}`], [reem, `${g.subjectGrade}: 83${g.passed}`], [huda, '40 من 40']] as const) {
    await visit(browser, who, async (page) => {
      await go(page, g.title)
      await expect(gradeCard(page, FIQH)).toContainText(text)
      await look(page, 'grades-at-the-end')
      await neverSends(page, ['/student/grades'], [khaled, huda, omar, reem].filter((one) => one !== who).map((one) => one.fullName))
      await go(page, t.listTitle, new RegExp(e.type.MIDTERM))
      await look(page, 'corrected-result')
    })
  }
})
