import { randomUUID } from 'node:crypto'
import { expect, type TestInfo } from '@playwright/test'
import { fillText } from '../../src/lib/i18n'
import { ADMIN, logIn, messages, type Account } from './accounts'
import {
  currentYear, db, endMember, insertAccount, insertListStudents, insertMember, insertStructureClass, newPerson, pastOrFutureYear, projectNumber,
} from './db'
import { expectNoSidewaysScroll, ready } from './lecture-checks'
import { watchBodies, watchResponses } from './secrets'
import { test } from './test'

// Spec 2, task 55: what teachers and students see, and the pages that do not exist. The mobile project is 360 × 640

const t = messages.academics

test.afterAll(() => db.$disconnect())

/** A teacher with one subject of two classes, and a student of it who has more that the teacher must not see */
async function school(testInfo: TestInfo, number: number) {
  const code = `${number}${projectNumber(testInfo) + 1}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  const year = await currentYear()
  const account = async (n: number, role: 'STUDENT' | 'TEACHER' = 'STUDENT') => {
    const person = newPerson(testInfo, 14, 50 + number * 10 + n, role)
    return { ...person, id: await insertAccount(person, role) }
  }
  const long = 'ومقاصد الشريعة الإسلامية والقواعد الفقهية الكبرى'
  const first = await insertStructureClass(year.id, `صف البنين المسائي ${long} ${code}`, 1, [
    { name: `أصول الفقه ${long} ${code}` },
    { name: `مادة أخرى ${code}` },
  ])
  const [taught, other] = first.offerings
  const second = await insertStructureClass(year.id, `صف البنات ${code}`, 1, [{ name: taught.name, offeringId: taught.id }])
  const left = await insertStructureClass(year.id, `صف مغادر ${code}`, 1)
  const mistake = await insertStructureClass(year.id, `صف بالخطأ ${code}`, 1)

  const teacher = await account(1, 'TEACHER')
  await db.teacherAssignment.create({
    data: { offeringId: taught.id, teacherId: teacher.id, startedById: teacher.id, startedOn: new Date() },
  })
  const student = await account(2)
  await insertMember(student.id, first.id, [taught.id, other.id])
  // A subject-only membership would do too: what matters is that both are over
  const reason = `سبب لا يراه إلا المدير ${code}`
  const old = await db.classMembership.create({
    data: {
      studentId: student.id, classId: left.id, kind: 'SUBJECT_ONLY', startedOn: new Date('2026-01-01'), openedAt: new Date(),
      startActionId: (await db.studentAction.create({ data: { studentId: student.id, createdAt: new Date() } })).id,
    },
  })
  await endMember(student.id, old.id, 'LEFT', reason)
  const wrong = await db.classMembership.create({
    data: {
      studentId: student.id, classId: mistake.id, kind: 'SUBJECT_ONLY', startedOn: new Date('2026-01-01'), openedAt: new Date(),
      startActionId: (await db.studentAction.create({ data: { studentId: student.id, createdAt: new Date() } })).id,
    },
  })
  await endMember(student.id, wrong.id, 'MISTAKE')

  const names = Array.from({ length: 21 }, (_, i) => `زميل ${code} ${String(i + 1).padStart(2, '0')}`)
  await insertListStudents(names, first.id, [taught.id])
  const inSecond = `طالبة ${code}`
  await insertListStudents([inSecond], second.id, [taught.id])
  return { code, account, teacher, student, first, second, left, mistake, taught, other, reason, names, inSecond }
}

const contact = (people: Account[]) => people.flatMap((person) => [person.phoneNumber, person.idNumber])

test('a teacher sees the own offering and its students, and nothing else', async ({ page }, testInfo) => {
  const s = await school(testInfo, 0)
  const check = watchBodies(page)
  const secrets = watchResponses(page)
  await logIn(page, s.teacher)

  await page.goto('/teacher/offerings')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.page.myOfferings)
  const offering = page.getByRole('link', { name: new RegExp(s.taught.name) })
  await expect(offering).toHaveCount(1)
  await expect(offering).toContainText(fillText(t.pages.studentCount, { count: 23 }))
  await expect(page.getByText(s.other.name)).toHaveCount(0)
  await expectNoSidewaysScroll(page)

  await offering.click()
  await expect(page.getByRole('heading', { name: t.pages.students, level: 2 })).toBeVisible()
  // Each card of a student has one link to the recitation
  const cards = page.getByRole('link', { name: new RegExp(`^${t.pages.recitationLink}:`) })
  await expect(cards).toHaveCount(20)
  await expectNoSidewaysScroll(page)
  await page.getByRole('navigation', { name: messages.pagination.label }).getByRole('link', { name: messages.pagination.next }).click()
  await expect(cards).toHaveCount(3)

  await page.getByRole('combobox', { name: t.pages.classFilter }).selectOption(s.second.id)
  await page.getByRole('button', { name: t.pages.search }).click()
  await expect(cards).toHaveCount(1)
  await expect(page.getByText(s.inSecond)).toBeVisible()
  await page.getByRole('combobox', { name: t.pages.classFilter }).selectOption('')
  await page.getByLabel(t.pages.nameSearch).fill(s.student.fullName)
  await page.getByRole('button', { name: t.pages.search }).click()
  // The answer of this search, not the one card of the search before: a new text would be typed into the old form
  await expect(page.getByText(s.inSecond)).toHaveCount(0)
  await expect(cards).toHaveCount(1)
  // One card was there before too, so its name tells that the new page came
  await expect(page.getByText(s.student.fullName)).toBeVisible()
  await page.getByLabel(t.pages.nameSearch).fill('لا أحد بهذا الاسم')
  await page.getByRole('button', { name: t.pages.search }).click()
  await expect(page.getByText(t.new.nothingFound)).toBeVisible()

  await page.getByLabel(t.pages.nameSearch).fill(s.student.fullName)
  await page.getByRole('button', { name: t.pages.search }).click()
  await cards.click()
  const save = page.getByRole('button', { name: t.pages.recordRecitation })
  await ready(save)
  await save.click()
  await expect(page.getByText(t.recitationResultRequired)).toBeVisible()
  await page.getByRole('radio', { name: t.recitation.PASSED, exact: true }).check()
  await save.dblclick()
  await expect(page.getByText(t.new.saved)).toBeVisible()
  // 16.9: nothing more after a pass, and one entry for the double click
  await expect(save).toHaveCount(0)
  expect(await db.year3Recitation.count({ where: { studentId: s.student.id } })).toBe(1)
  await expectNoSidewaysScroll(page)

  const hidden = [s.other.name, s.left.name, s.mistake.name, s.reason, ...contact([s.student])]
  await check(hidden, s.taught.name)
  await secrets.check([s.student.idNumber])

  // Without an assignment there is a message only
  const nobody = await s.account(3, 'TEACHER')
  await page.context().clearCookies()
  await logIn(page, nobody)
  await page.goto('/teacher/offerings')
  await expect(page.getByText(t.note.noAssignments)).toBeVisible()
  await page.goto(`/teacher/offerings/${s.taught.id}`)
  await expect(page).toHaveURL('/403')
})

test('a student sees the own classes and subjects with their labels, and nothing about others', async ({ page }, testInfo) => {
  const s = await school(testInfo, 1)
  const check = watchBodies(page)
  const secrets = watchResponses(page)
  await logIn(page, s.student)

  await page.goto('/student/classes')
  const card = (name: string) => page.getByRole('link', { name: new RegExp(name) })
  await expect(card(s.first.name)).toContainText(t.status.CURRENT)
  await expect(card(s.left.name)).toContainText(t.status.LEFT)
  await expect(page.getByText(s.mistake.name)).toHaveCount(0)
  await expectNoSidewaysScroll(page)

  await card(s.first.name).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(s.first.name)
  await expect(page.getByText(s.taught.name).first()).toBeVisible()
  await expect(page.getByText(s.other.name).first()).toBeVisible()
  await expectNoSidewaysScroll(page)

  await page.goto('/student/subjects')
  await expect(page.getByText(s.taught.name)).toBeVisible()
  await expect(page.getByText(s.other.name)).toBeVisible()
  await expectNoSidewaysScroll(page)

  // The class of the "added by mistake" mark, a class of another student and a wrong ID look the same
  for (const id of [s.mistake.id, s.second.id, randomUUID(), 'not-an-id']) {
    await page.goto(`/student/classes/${id}`)
    await expect(page).toHaveURL('/403')
  }

  const admin = await db.user.findFirstOrThrow({ where: { phoneNumber: ADMIN.phoneNumber } })
  await check([s.reason, s.mistake.name, s.names[0], s.inSecond, s.second.name, admin.fullName, '0590000999', s.teacher.phoneNumber], s.first.name)
  await secrets.check([s.student.idNumber, s.teacher.idNumber, ADMIN.idNumber])

  const fresh = await s.account(3)
  await page.context().clearCookies()
  await logIn(page, fresh)
  await page.goto('/student/classes')
  await expect(page.getByText(t.note.noClasses)).toBeVisible()
  await page.goto('/student/subjects')
  await expect(page.getByText(t.note.noCurrentSubjects)).toBeVisible()
})

test('the record of a student after four years: the earlier classes are closed, and a way back opens the right one', async ({ page }, testInfo) => {
  const code = `${projectNumber(testInfo) + 1}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  const studentId = await insertAccount(newPerson(testInfo, 14, 45))
  const classes: Awaited<ReturnType<typeof insertStructureClass>>[] = []
  for (const [i, year] of [await pastOrFutureYear(2023), await pastOrFutureYear(2024), await pastOrFutureYear(2025), await currentYear()].entries()) {
    const subjects = Array.from({ length: 6 }, (_, n) => ({ name: `مادة السجل ${code} ${i + 1}-${n + 1}` }))
    const klass = await insertStructureClass(year.id, `صف السجل ${code} ${i + 1}`, (i + 1) as 1 | 2 | 3 | 4, subjects)
    const started = year.startDate.toISOString().slice(0, 10)
    await insertMember(studentId, klass.id, klass.offerings.map(({ id }) => id), started, (i + 1) as 1 | 2 | 3 | 4)
    if (i < 3) {
      const action = await db.studentAction.create({ data: { studentId, createdAt: new Date() } })
      await db.classMembership.updateMany({ where: { studentId, classId: klass.id }, data: { result: 'PASSED', resultAt: new Date(), resultActionId: action.id } })
    }
    classes.push(klass)
  }
  await logIn(page, ADMIN)
  await page.goto(`/admin/students/${studentId}`)
  const card = (i: number) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: new RegExp(`صف السجل ${code} ${i + 1}`) }) })
  const lectures = (i: number) => card(i).getByRole('link', { name: `${messages.lectures.page.attendance}: ${classes[i].offerings[5].name}` })
  await expect(lectures(3)).toBeVisible()
  for (const i of [0, 1, 2]) {
    await expect(card(i).locator('summary')).toContainText(t.status.PASSED)
    await expect(lectures(i)).toBeHidden()
  }
  await expectNoSidewaysScroll(page)
  const height = () => page.evaluate(() => document.documentElement.scrollHeight)
  const closed = await height()
  await page.screenshot({ path: testInfo.outputPath('record-closed.png'), fullPage: true })

  // With the keyboard, and back again to the same subject
  const summary = card(0).locator('summary')
  await ready(summary)
  await summary.focus()
  await page.keyboard.press('Enter')
  await expect(lectures(0)).toBeVisible()
  await page.evaluate(() => document.querySelectorAll('details').forEach((details) => { details.open = true }))
  const open = await height()
  console.log(`the record of four years: ${closed} px closed, ${open} px open`)
  expect(closed).toBeLessThan(open / 2)
  await lectures(0).click()
  await expect(page).toHaveURL(/attendance\?enrollment=/)
  await page.getByRole('link', { name: t.pages.toRecord }).click()
  await expect(page).toHaveURL(new RegExp(`/admin/students/${studentId}#subject-`))
  await expect(lectures(0)).toBeInViewport()
  await expect(lectures(1)).toBeHidden()
  // The same address again, for example from a bookmark
  await page.reload()
  await expect(lectures(0)).toBeInViewport()
  await expect(lectures(1)).toBeHidden()
})

test('admin gets "page not found" for records that do not exist', async ({ page }) => {
  await logIn(page, ADMIN)
  const paths = [
    '/admin/academic-years/ID',
    '/admin/classes/ID',
    '/admin/classes/ID/edit',
    '/admin/classes/ID/results',
    '/admin/classes/ID/students/add',
    '/admin/classes/ID/subjects/add',
    '/admin/offerings/ID',
    '/admin/students/ID',
    '/admin/students/ID/transfer',
    '/admin/students/ID/place',
    '/admin/students/ID/subjects/add',
  ]
  for (const path of paths) {
    for (const id of [randomUUID(), 'not-an-id']) {
      await test.step(path.replace('ID', id), async () => {
        await page.goto(path.replace('ID', id))
        await expect(page.getByRole('heading', { name: messages.notFound.title })).toBeVisible()
      })
    }
  }
  await expectNoSidewaysScroll(page)
})
