import { expect } from '@playwright/test'
import { ADMIN, logIn, messages, TEACHER } from './accounts'
import { db } from './db'
import { expectNoSidewaysScroll } from './lecture-checks'
import { test } from './test'

const texts = messages.examsNew

test.afterAll(() => db.$disconnect())

for (const [who, address] of [[ADMIN, '/admin/exams'], [TEACHER, '/teacher/exams']] as const) {
  test(`the exams are a table on a computer and cards on a phone: ${address}`, async ({ page, viewport }) => {
    await logIn(page, who)
    await page.goto(address)
    const main = page.getByRole('main')
    const table = main.getByRole('table')
    const cards = main.getByRole('listitem').getByRole('link').filter({ hasText: messages.academics.semester.FIRST })

    /** Only one of the two is there for a screen reader and the keyboard */
    const expectOnce = async () => {
      const heard = (await main.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href')!)))
        .filter((href) => /[0-9a-f-]{36}$/.test(href))
      expect(heard.length).toBeGreaterThan(0)
      expect([...new Set(heard)]).toEqual(heard)
    }

    if (viewport!.width < 1024) {
      await expect(table).toHaveCount(0)
      await expect(cards.first()).toBeVisible()
      await expectOnce()
      await expectNoSidewaysScroll(page)
      return
    }

    await expect(cards).toHaveCount(0)
    await expect(table.getByRole('columnheader')).toHaveText([
      messages.academics.pages.subject, messages.lectures.new.classLabel, texts.typeLabel, texts.start, texts.end,
      messages.accounts.status, texts.missingHead,
    ])
    await expectOnce()
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: 720 })
      expect(await table.evaluate((node) => node.scrollWidth <= node.parentElement!.clientWidth)).toBe(true)
      await expectNoSidewaysScroll(page)
    }

    // The same exams as in the cards, in the same order
    const inTable = await table.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
    const inCards = await main.locator('ul.lg\\:hidden a').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
    expect(inTable.length).toBeGreaterThan(0)
    expect(inTable).toEqual(inCards)
    await table.getByRole('link').first().click()
    await expect(page).toHaveURL(inTable[0]!)
  })
}
