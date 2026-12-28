import { expect, type Locator, type Page } from '@playwright/test'
import { ADMIN, logIn, messages } from './accounts'
import { currentYear, db, insertListStudents, insertStructureClass, projectNumber } from './db'
import { ready } from './lecture-checks'
import { test } from './test'

// What looked different in Safari or Firefox on a computer or an iPad (2026-12-28). In every browser, because one that is
// right today can change too

const COMPUTER = { width: 1280, height: 720 }
const IPAD = { width: 820, height: 1180 }

test.afterAll(() => db.$disconnect())

/** The strongest contrast to white in a picture */
async function contrast(page: Page, picture: Buffer) {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (sign) => sign.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width: image.width, height: image.height })
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    const light = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
    let strongest = 1
    for (let at = 0; at < data.length; at += 4) {
      strongest = Math.max(strongest, 1.05 / (0.2126 * light(data[at]) + 0.7152 * light(data[at + 1]) + 0.0722 * light(data[at + 2]) + 0.05))
    }
    return strongest
  }, picture.toString('base64'))
}

test('an empty box or circle to choose has a line that can be seen', async ({ page }) => {
  await page.setViewportSize(COMPUTER)
  await page.goto('/login')
  // Not by its role, which changes below
  const box = page.locator('input[type=checkbox], input[type=radio]')
  await ready(box)
  await expect(box).not.toBeChecked()
  // 3:1, as for every other line of a field. Safari drew 1.4:1
  expect(await contrast(page, await box.screenshot())).toBeGreaterThan(3)

  await box.evaluate((node: HTMLInputElement) => { node.type = 'radio' })
  expect(await contrast(page, await box.screenshot())).toBeGreaterThan(3)
})

test('date and time fields go from left to right on every form', async ({ page }) => {
  await page.setViewportSize(COMPUTER)
  await logIn(page, ADMIN)
  const { id } = await currentYear()
  const fields = page.locator('input:is([type=date], [type=time])')
  for (const path of ['/admin/academic-years', `/admin/academic-years/${id}`, '/admin/lectures']) {
    await page.goto(path)
    // In an Arabic field Safari shows 2026/12/28 for 28/12/2026
    expect(await fields.count()).toBeGreaterThan(1)
    for (const field of await fields.all()) await expect(field).toHaveCSS('direction', 'ltr')
  }
})

test('a dialog has no thin line under a text that is completely visible', async ({ page }) => {
  await page.setViewportSize(COMPUTER)
  await logIn(page, ADMIN)
  await page.goto('/admin/accounts')
  const open = page.getByRole('button', { name: messages.accounts.deactivate.open }).first()
  await ready(open)
  await open.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const text = dialog.locator('.scroll-shadows')
  // For every part of a pixel at the end of the text
  for (const height of [30, 30.2, 30.4, 30.6, 30.8]) {
    await text.evaluate((node, value) => {
      const content = document.createElement('div')
      content.style.height = `${value}px`
      node.replaceChildren(content)
    }, height)
    const area = (await text.boundingBox())!
    expect(area.height).toBeCloseTo(height, 0)
    const picture = await page.screenshot({ clip: { x: area.x, y: area.y - 2, width: 40, height: area.height + 4 } })
    expect(await contrast(page, picture), `${height}px`).toBeLessThan(1.01)
  }
})

/** The room that the chosen text of a list leaves. clientWidth is a whole number, so it can be a part of a pixel wrong */
const roomOf = (list: Locator) => list.evaluate((node: HTMLSelectElement) => {
  const style = getComputedStyle(node)
  const canvas = document.createElement('canvas').getContext('2d')!
  canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const room = node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  return room - canvas.measureText(node.selectedOptions[0].label).width
})

test('the texts and fields of the recitation and of the pass mark have the right size', async ({ page }) => {
  await logIn(page, ADMIN)
  const { id } = await currentYear()
  for (const size of [IPAD, COMPUTER]) {
    await page.setViewportSize(size)
    await page.goto('/admin/recitations')
    await page.evaluate(() => document.fonts.ready)
    for (const list of await page.getByRole('combobox').all()) expect(await roomOf(list)).toBeGreaterThan(-1)

    // Each browser has its own width for a field without one: Safari 342 px, Firefox 244 px
    await page.goto(`/admin/academic-years/${id}`)
    const field = (await page.getByLabel(messages.grades.passMark, { exact: true }).boundingBox())!
    expect(field.width).toBeGreaterThan(190)
    expect(field.width).toBeLessThanOrEqual(200)
  }
})

test('a long list in two columns breaks no name, and its line goes through no text', async ({ page }, testInfo) => {
  const code = `${projectNumber(testInfo)}${testInfo.repeatEachIndex}${testInfo.workerIndex}`
  const klass = await insertStructureClass((await currentYear()).id, `صف الأعمدة ${code}`, 1, [{ name: `مادة الأعمدة ${code}` }])
  const long = 'عبد الرحمن بن محمد بن عبد العزيز التميمي الخليلي'
  await insertListStudents(
    Array.from({ length: 15 }, (_, i) => `${i % 3 === 0 ? `${long} ${long}` : 'طالب'} ${code} ${i + 1}`),
    klass.id, [klass.offerings[0].id]
  )
  await logIn(page, ADMIN)
  for (const [size, columns] of [[COMPUTER, 2], [IPAD, 1]] as const) {
    await page.setViewportSize(size)
    await page.goto(`/admin/offerings/${klass.offerings[0].id}/activities`)
    const list = page.locator('.list-columns')
    await expect(list.locator('> li')).toHaveCount(15)
    const rows = await list.locator('> li').evaluateAll((nodes) => nodes.map((node) => {
      const { left, right } = node.getBoundingClientRect()
      return { left: Math.round(left), right: Math.round(right), parts: node.getClientRects().length, wide: node.scrollWidth - node.clientWidth }
    }))
    expect(new Set(rows.map((row) => row.left)).size).toBe(columns)
    for (const { parts, wide } of rows) expect([parts, wide]).toEqual([1, 0])
    if (columns === 2) {
      const [right, left] = [rows[0], rows[14]]
      expect(left.right).toBeLessThanOrEqual(right.left + 1)
    }
  }
})
