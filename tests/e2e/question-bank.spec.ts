import { expect, type Page, type TestInfo } from '@playwright/test'
import { lines, makeDocx, t } from '../unit/question-import/make-docx'
import { ADMIN, logIn, messages } from './accounts'
import { db } from './db'
import { expectFocusVisible, expectNoSidewaysScroll, ready } from './lecture-checks'
import { test } from './test'

// The bank and the Word import as admin uses them (question-bank-exams task 46). The mobile project is 360 × 640

const texts = messages.questionBank
const imports = messages.questionImport
const labels = messages.examsNew
const bank = messages.questionBankNew

test.afterAll(() => db.$disconnect())

async function newSubject(testInfo: TestInfo, number: number) {
  const code = `${testInfo.project.name} ${testInfo.repeatEachIndex} ${testInfo.workerIndex} ${number}`
  const { id } = await db.subject.create({ data: { name: `مادة بنك ${code}` } })
  return { id, code }
}
const questionsOf = (subjectId: string) => db.question.count({ where: { subjectId } })
const question = (text: string, answer = 'الإجابة: ب') =>
  [text, 'أ) سنة', 'ب) فرض', 'ج) مكروهة', 'د) مباحة', ...(answer ? [answer] : []), 'الصعوبة: سهل'].join('\n')
const inDialog = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true })

test('admin imports a Word file, changes the selection, and loses the connection', async ({ page, context }, testInfo) => {
  const { id, code } = await newSubject(testInfo, 1)
  const first = `ما حكم النية في الوضوء ${code}؟`
  const second = `كم عدد أركان الإسلام ${code}؟`
  const noAnswer = `سؤال بلا إجابة ${code}؟`
  const file = makeDocx([question(first), question(second), question(noAnswer, ''), question(first)].map(lines).join(t('')))

  await logIn(page, ADMIN)
  await page.goto(`/admin/question-bank/${id}`)
  await page.getByRole('link', { name: imports.action.open }).click()
  const open = page.getByRole('button', { name: messages.questionImportNew.preview })
  const input = page.getByLabel(labels.chooseFile)
  await ready(input)
  await input.setInputFiles({ name: 'أسئلة.docx', mimeType: 'application/octet-stream', buffer: file })

  await context.setOffline(true)
  await open.click()
  await expect(page.getByText(texts.connectionLost)).toBeVisible()
  // The file is still chosen, so a second tap is enough
  await expect(page.getByText('أسئلة.docx')).toBeVisible()
  await context.setOffline(false)
  await open.click()

  await expect(page.getByRole('heading', { level: 1, name: messages.questionImportNew.preview })).toBeVisible()
  await expect(page.getByText('صالحة: 2، فيها أخطاء: 1، مكررة: 1')).toBeVisible()
  await expect(page.getByText('الأسئلة المختارة: 2')).toBeVisible()
  await expectNoSidewaysScroll(page)
  expect(await questionsOf(id)).toBe(0)

  const box = page.getByRole('checkbox', { name: /رقم 2 / })
  await ready(box)
  await box.uncheck()
  await expect(page.getByText('الأسئلة المختارة: 1')).toBeVisible()
  // 6.6: the choice stays when admin looks at another part of the file
  await page.getByRole('link', { name: messages.questionImportNew.filter.errors }).click()
  await expect(page.getByText(imports.problem.noAnswer)).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByRole('link', { name: messages.accounts.list.all, exact: true }).click()
  await expect(box).not.toBeChecked()

  const confirm = page.getByRole('button', { name: imports.action.confirm, exact: true })
  await confirm.click()
  await expect(page.getByRole('dialog')).toContainText('عددها: 1')
  await expect(inDialog(page, messages.ui.cancel)).toBeFocused()
  await context.setOffline(true)
  await inDialog(page, imports.action.confirm).click()
  await expect(page.getByRole('dialog').getByText(texts.connectionLost)).toBeVisible()
  expect(await questionsOf(id)).toBe(0)
  await inDialog(page, messages.ui.cancel).click()
  await expect(confirm).toBeFocused()
  await expect(box).not.toBeChecked()
  await context.setOffline(false)

  await confirm.click()
  await inDialog(page, imports.action.confirm).dblclick()
  await expect(page.getByText('تم استيراد الأسئلة. عددها: 1')).toBeVisible()
  expect(await questionsOf(id)).toBe(1)

  // Back to the preview of an imported file: nothing can be imported twice
  await page.getByRole('link', { name: texts.title }).last().click()
  await expect(page.getByRole('article')).toContainText(first)
  await page.goBack()
  await expect(page).toHaveURL(/\/import\//)
  // 6.9: the old preview can still be on the screen. A second confirmation only repeats the first answer
  if (await confirm.isVisible()) {
    await confirm.click()
    await inDialog(page, imports.action.confirm).click()
    await expect(page.getByText('تم استيراد الأسئلة. عددها: 1')).toBeVisible()
  }
  expect(await questionsOf(id)).toBe(1)

  // 6.7: hiding the questions of the whole file
  await page.goto(`/admin/question-bank/${id}/imports`)
  const hide = page.getByRole('button', { name: `${imports.action.hide}: أسئلة.docx` })
  await ready(hide)
  await hide.click()
  await inDialog(page, imports.action.hide).click()
  await expect(page.getByText('الظاهرة منها: 0')).toBeVisible()
  expect(await db.question.count({ where: { subjectId: id, hiddenAt: null } })).toBe(0)
})

test('admin adds, edits and hides a question, and a lost connection keeps the form', async ({ page, context }, testInfo) => {
  const { id, code } = await newSubject(testInfo, 2)
  const text = `ما حكم المسح على الخفين ${code}؟`
  const options = ['واجب', 'جائز', 'مكروه', 'حرام']

  await logIn(page, ADMIN)
  await page.goto(`/admin/question-bank/${id}`)
  const add = page.getByRole('button', { name: texts.action.add, exact: true })
  await ready(add)
  await add.click()
  await page.getByLabel(labels.questionText).fill(text)
  for (const [index, letter] of ['أ', 'ب', 'ج', 'د'].entries()) {
    await page.getByRole('textbox', { name: `الخيار ${letter}` }).fill(options[index])
  }
  const save = page.getByRole('button', { name: messages.ui.save })
  // Without the correct answer: nothing is saved and the values stay
  await save.click()
  await expect(page.getByText(texts.correctRequired)).toBeVisible()
  await expect(page.getByLabel(labels.questionText)).toHaveValue(text)
  await page.getByRole('radio', { name: `${labels.correctAnswer}: ب` }).check()

  await context.setOffline(true)
  await save.click()
  await expect(page.getByText(texts.connectionLost)).toBeVisible()
  await expect(page.getByLabel(labels.questionText)).toHaveValue(text)
  await expect(page.getByRole('textbox', { name: 'الخيار د' })).toHaveValue('حرام')
  await expect(page.getByRole('radio', { name: `${labels.correctAnswer}: ب` })).toBeChecked()
  expect(await questionsOf(id)).toBe(0)
  await context.setOffline(false)
  await expectNoSidewaysScroll(page)

  await save.dblclick()
  await expect(page.getByText(bank.saved)).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(1)
  expect(await questionsOf(id)).toBe(1)

  await page.getByRole('link', { name: `${bank.open}: ${text}` }).click()
  await expect(page.getByRole('heading', { level: 1, name: bank.question })).toBeVisible()
  const edit = page.getByRole('button', { name: messages.ui.edit })
  await ready(edit)
  await edit.click()
  await page.getByRole('textbox', { name: 'الخيار أ' }).fill('مستحب')
  await context.setOffline(true)
  await save.click()
  await expect(page.getByText(texts.connectionLost)).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'الخيار أ' })).toHaveValue('مستحب')
  await context.setOffline(false)
  await save.click()
  await expect(page.getByText(bank.saved)).toBeVisible()
  await expect(page.getByRole('article').first()).toContainText('مستحب')

  const hide = page.getByRole('button', { name: texts.action.hide })
  await hide.click()
  await expect(inDialog(page, messages.ui.cancel)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(hide).toBeFocused()
  await expectFocusVisible(page)
  await hide.click()
  await inDialog(page, texts.action.hide).click()
  const show = page.getByRole('button', { name: texts.action.show })
  await expect(show).toBeFocused()
  await expect(page.getByRole('article').first()).toContainText(texts.hidden)
  expect((await db.question.findFirstOrThrow({ where: { subjectId: id } })).hiddenAt).not.toBeNull()
})
