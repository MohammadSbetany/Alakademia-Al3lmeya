import { expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertClass, insertCourse, insertQuestion, insertStudent, newPerson } from './db'
import { largeBook, newReader, newSubject, publish, test, testBook } from './books-setup'
import { ready } from './lecture-checks'

const SHOTS = '/private/tmp/claude-501/s/600476015816/scratchpad/firefox-shots/'
const shot = (page: Page, name: string, fullPage = true) => page.screenshot({ path: `${SHOTS}${name}.png`, fullPage })
const t = messages.lectures.new
const labels = messages.examsNew
const log = (...x: unknown[]) => console.log('LOOK', ...x)

test('lecture form', async ({ page }, info) => {
  const course = await insertCourse(info, 11, 1)
  await logIn(page, ADMIN)
  await page.goto(`/admin/offerings/${course.offering}/lectures/weekly`)
  await ready(page.getByRole('button', { name: t.preview }))
  await shot(page, 'lecture-empty')
  // Typed as a person does it, key by key
  await page.getByLabel(t.from).focus()
  await page.keyboard.type('10012026', { delay: 30 })
  log('date typed', await page.getByLabel(t.from).inputValue())
  await page.getByLabel(t.start).focus()
  await page.keyboard.type('0915AM', { delay: 30 })
  log('time typed', await page.getByLabel(t.start).inputValue())
  await page.getByLabel(t.end).focus()
  await page.keyboard.type('٠٩٣٠AM', { delay: 30 })
  log('time typed with Arabic digits', JSON.stringify(await page.getByLabel(t.end).inputValue()))
  await page.getByLabel(t.from).fill(`${course.startYear}-10-01`)
  await page.getByLabel(t.to).fill(`${course.startYear}-10-31`)
  await page.getByLabel(t.weekday).selectOption('0')
  await page.getByLabel(t.start).fill('10:00')
  await page.getByLabel(t.end).fill('11:00')
  await page.getByRole('button', { name: t.preview }).click()
  await expect(page.getByRole('checkbox').first()).toBeVisible()
  await page.getByLabel(t.from).click()
  await shot(page, 'lecture-filled')
  // Reload: what does Firefox bring back, and does the page know it?
  await page.reload()
  await ready(page.getByRole('button', { name: t.preview }))
  log('after reload', await page.getByLabel(t.from).inputValue(), await page.getByLabel(t.start).inputValue(), await page.getByLabel(t.weekday).inputValue())
  // The dialog
  await page.goto(`/admin/offerings/${course.offering}/lectures/weekly`)
  await ready(page.getByRole('button', { name: t.preview }))
  await page.getByLabel(t.from).fill('2025-03-01')
  await page.getByLabel(t.to).fill('2025-03-31')
  await page.getByLabel(t.weekday).selectOption('0')
  await page.getByLabel(t.start).fill('10:00')
  await page.getByLabel(t.end).fill('11:00')
  await page.getByRole('button', { name: t.preview }).click()
  await page.getByRole('button', { name: t.create }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await shot(page, 'dialog', false)
})

test('exam form', async ({ page }, info) => {
  const course = await insertCourse(info, 16, 20)
  for (const text of ['ما أول أركان الإسلام؟', 'كم صلاة في اليوم؟']) await insertQuestion(course.subject, course.teacherId, text)
  const { id } = await db.exam.create({ data: { offeringId: course.offering, type: 'MIDTERM', percentage: 40, createdAt: new Date() } })
  await logIn(page, ADMIN)
  await page.goto(`/admin/exams/${id}`)
  const duration = page.getByLabel(labels.duration)
  await ready(duration)
  await duration.focus()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('٤٥')
  for (const [key, time] of [['start', '09:00'], ['end', '15:00']] as const) {
    await page.getByLabel(`${labels.day}: ${labels[key]}`).fill(`${course.startYear}-10-01`)
    await page.getByLabel(`${labels.time}: ${labels[key]}`).fill(time)
  }
  await shot(page, 'exam-form')
  await page.locator('form').filter({ has: duration }).getByRole('button', { name: messages.ui.save, exact: true }).click()
  await expect(page.getByText(labels.saved)).toBeVisible()
  log('exam', JSON.stringify(await db.exam.findUnique({ where: { id }, select: { durationMinutes: true, startsAt: true, endsAt: true } })))
  await shot(page, 'exam-saved')
  await page.goto('/admin/exams')
  await shot(page, 'exams')
})

test('reader and download', async ({ page }, info) => {
  const subject = await newSubject('فقه العبادات')
  const file = testBook('book.pdf', { pages: 6, imageBytes: 900_000 })
  const edition = await publish(subject.id, file)
  const student = await newReader(info, 8, 1, subject.id)
  await logIn(page, student)
  await page.goto('/books')
  await shot(page, 'books')
  const downloading = page.waitForEvent('download')
  await page.getByRole('link', { name: new RegExp(`تحميل.*: ${subject.name}`) }).click()
  const download = await downloading
  log('download', download.suggestedFilename(), readFileSync(await download.path()).equals(readFileSync(file)))
  await page.goto(`/books/${edition.id}`)
  const canvas = page.getByRole('img').locator('canvas')
  await expect(canvas).toBeVisible()
  await expect(page.getByText(messages.books.pageLoading)).toHaveCount(0)
  await shot(page, 'reader')
  await page.getByRole('button', { name: messages.books.zoomIn }).click()
  await page.getByRole('button', { name: messages.books.zoomIn }).click()
  const box = (await page.getByRole('img').boundingBox())!
  const before = await canvas.getAttribute('style')
  await page.mouse.move(box.x + 300, box.y + 200)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 100, { steps: 5 })
  await page.mouse.up()
  log('drag', before, '->', await canvas.getAttribute('style'))
  await shot(page, 'reader-zoomed', false)
})

test('a large book', async ({ page }) => {
  test.setTimeout(400_000)
  const subject = await newSubject('كتاب كبير')
  const path = await largeBook('كتاب كبير.pdf', { pages: 150, imageBytes: 1_000_000 })
  await logIn(page, ADMIN)
  await page.goto(`/admin/books/${subject.id}`)
  const input = page.locator('input[type=file]').first()
  await ready(input)
  await shot(page, 'upload-empty')
  const begin = Date.now()
  await input.setInputFiles(path)
  await expect(page.getByRole('progressbar')).toBeVisible()
  await page.waitForTimeout(700)
  await shot(page, 'upload-running')
  const publishButton = page.getByRole('button', { name: /نشر/ }).first()
  await expect(publishButton).toBeVisible({ timeout: 300_000 })
  log('upload took', Date.now() - begin)
  await shot(page, 'upload-ready')
  await publishButton.click()
  await page.waitForTimeout(1000)
  await shot(page, 'upload-publish', false)
})

test('tables, results and the PDF', async ({ page }, info) => {
  const ids = await insertClass(info, 21)
  await insertStudent(newPerson(info, 21, 5), { klass: ids.klass, offering: ids.offering })
  await logIn(page, ADMIN)
  for (const [name, path] of [
    ['dashboard', '/admin/dashboard'],
    ['accounts', '/admin/accounts'],
    ['class', `/admin/classes/${ids.klass}`],
    ['offering', `/admin/offerings/${ids.offering}`],
    ['offering-grades', `/admin/offerings/${ids.offering}/grades`],
    ['activities', `/admin/offerings/${ids.offering}/activities`],
    ['student', `/admin/students/${ids.student}`],
    ['lectures', '/admin/lectures'],
    ['audit', '/admin/audit-log'],
    ['year', `/admin/academic-years/${ids.year}`],
  ]) {
    const answer = await page.goto(path)
    log(name, answer?.status())
    await shot(page, name)
  }
  await page.goto(`/admin/ready-results/${ids.readyExam}?class=${ids.klass}`)
  await expect(page.locator('article canvas, article [role=img]').first()).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await shot(page, 'pdf')
  const saving = page.waitForEvent('download')
  await page.locator('article section').filter({ hasText: messages.readyResults.answersFile }).getByRole('button', { name: messages.readyResults.download }).click()
  const saved = await saving
  await saved.saveAs(`${SHOTS}answers.pdf`)
  log('pdf name', saved.suggestedFilename())
})

test('reload keeps nothing that the page does not know', async ({ page }, info) => {
  const course = await insertCourse(info, 10, 10)
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts/create')
  await ready(page.getByLabel(messages.fields.phoneNumber))
  await page.getByLabel(messages.fields.phoneNumber).fill('0590000000')
  await page.locator('main select').first().selectOption({ index: 1 }).catch(() => {})
  await page.reload()
  log('account form after reload', JSON.stringify(await page.getByLabel(messages.fields.phoneNumber).inputValue()), 'disabled buttons', await page.locator('button:disabled').count())
  await page.goto(`/admin/offerings/${course.offering}/activities`)
  const fields = page.locator('main input[inputmode=decimal]')
  await ready(fields.first())
  await fields.first().fill('١٢٫٥')
  page.on('dialog', (dialog) => dialog.accept())
  await page.reload()
  log('activities after reload', JSON.stringify(await fields.first().inputValue()))
})
