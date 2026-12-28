import { expect } from '@playwright/test'
import { ADMIN, logIn, messages, STUDENT, TEACHER } from './accounts'
import { expectNoSidewaysScroll, pressTab } from './lecture-checks'
import { test } from './test'

const { academics, books, examTaking, exams, grades, lectures, navigation, questionBank } = messages
const ROLES = [
  {
    who: ADMIN,
    bar: [navigation.dashboard, navigation.accounts, academics.new.classes, academics.page.waiting],
    wide: [lectures.page.lectures, exams.title, academics.new.subjects, books.title],
  },
  {
    who: TEACHER,
    bar: [navigation.dashboard, lectures.page.mine, academics.page.myOfferings, exams.title],
    wide: [questionBank.title, books.myBooks],
  },
  {
    who: STUDENT,
    bar: [navigation.dashboard, lectures.page.mine, academics.page.myClasses, grades.title, examTaking.listTitle],
    wide: [academics.page.mySubjects, books.myBooks],
  },
]

for (const { who, bar, wide } of ROLES) {
  test(`the header of a computer has more links, and the bar of a phone is as before: ${who.home}`, async ({ page, viewport }) => {
    await logIn(page, who)
    const nav = page.getByRole('navigation', { name: navigation.label })
    const links = nav.getByRole('link')

    if (viewport!.width < 1024) {
      await expect(links).toHaveText(bar)
      const box = (await nav.boundingBox())!
      expect(Math.round(box.y + box.height)).toBe(viewport!.height)
      return
    }

    await expect(links).toHaveText([...bar, ...wide])
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: 720 })
      await expectNoSidewaysScroll(page)
      // One line, from right to left
      const places = await links.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()).map(({ x, y }) => ({ x, y })))
      expect(new Set(places.map(({ y }) => y)).size).toBe(1)
      expect(places.map(({ x }) => x)).toEqual(places.map(({ x }) => x).toSorted((a, b) => b - a))
    }

    // Every new link opens its page, and is marked there
    for (const name of wide) {
      await nav.getByRole('link', { name, exact: true }).click()
      await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()
      await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page')
      await expect(nav.locator('[aria-current]')).toHaveCount(1)
    }

    // The way past the links is still the first stop of Tab
    await page.reload()
    await pressTab(page)
    await expect(page.getByRole('button', { name: navigation.skip })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('main')).toBeFocused()
  })
}
