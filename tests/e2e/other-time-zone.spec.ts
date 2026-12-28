import { expect } from '@playwright/test'
import { hebronMoment } from '../../src/lib/academics/calendar'
import { formatDateTime, formatDay, formatSlot } from '../../src/lib/i18n'
import { ADMIN, logIn, messages } from './accounts'
import { db, insertCourse, today } from './db'
import { ready } from './lecture-checks'
import { test } from './test'

// Admin travels: the phone is in another time zone, and its clock is wrong. Every date and time on the site is still the
// one of Hebron, in the fields, on the page and in the database

const texts = messages.exams
const labels = messages.examsNew

test.afterAll(() => db.$disconnect())

for (const [timezoneId, wrongBy] of [['America/Los_Angeles', -30], ['Pacific/Kiritimati', 30]] as const) {
  test.describe(`a phone in ${timezoneId}`, () => {
    test.use({ timezoneId })
    test.beforeEach(({ page }) => page.clock.setFixedTime(new Date(Date.now() + wrongBy * 3_600_000)))
    const number = wrongBy > 0 ? 10 : 0

    test('the dates of an exam and "it starts at once"', async ({ page }, testInfo) => {
      const course = await insertCourse(testInfo, 29, number + 1)
      const { id } = await db.exam.create({
        data: { offeringId: course.offering, type: 'MIDTERM', percentage: 40, createdAt: new Date() },
      })
      const day = `${course.startYear}-10-05`
      const field = (part: 'day' | 'time', side: 'start' | 'end') => page.getByLabel(`${labels[part]}: ${labels[side]}`)
      const dates = { start: hebronMoment(day, '00:30'), end: hebronMoment(day, '23:45') }

      await logIn(page, ADMIN)
      await page.goto(`/admin/exams/${id}`)
      await ready(page.getByLabel(labels.duration))
      for (const [side, time] of [['start', '00:30'], ['end', '23:45']] as const) {
        await field('day', side).fill(day)
        await field('time', side).fill(time)
      }
      await page.getByLabel(labels.duration).fill('60')
      await page.locator('form').filter({ has: page.getByLabel(labels.duration) })
        .getByRole('button', { name: messages.ui.save, exact: true }).click()
      await expect(page.getByText(labels.saved)).toBeVisible()
      expect(await db.exam.findUniqueOrThrow({ where: { id } })).toMatchObject({ startsAt: dates.start, endsAt: dates.end })

      await page.reload()
      await expect(field('day', 'start')).toHaveValue(day)
      await expect(field('time', 'start')).toHaveValue('00:30')
      await expect(field('time', 'end')).toHaveValue('23:45')
      const publish = page.getByRole('button', { name: texts.action.publish })
      await ready(publish)
      await publish.click()
      const dialog = page.getByRole('dialog')
      for (const side of ['start', 'end'] as const) {
        await expect(dialog).toContainText(formatDateTime(dates[side]).replace(/\s/g, ' '))
      }
      await expect(dialog).not.toContainText(texts.startsNow)

      // It starts one hour from now, or started one hour ago. The clock of the phone says something else
      for (const [hours, atOnce] of [[-1, true], [1, false]] as const) {
        await db.exam.update({ where: { id }, data: { startsAt: new Date(Date.now() + hours * 3_600_000) } })
        await page.reload()
        await ready(publish)
        await publish.click()
        await expect(dialog.getByText(texts.startsNow)).toHaveCount(atOnce ? 1 : 0)
      }
    })

    test('a lecture and the day on which a student left', async ({ page }, testInfo) => {
      const course = await insertCourse(testInfo, 29, number + 2)
      const day = `${course.startYear}-10-06`
      await logIn(page, ADMIN)
      await page.goto(`/admin/offerings/${course.offering}/lectures/add`)
      const add = page.getByRole('button', { name: messages.lectures.action.add })
      await ready(add)
      await page.getByLabel(messages.lectures.new.date).fill(day)
      await page.getByLabel(messages.lectures.new.start).fill('00:15')
      await page.getByLabel(messages.lectures.new.end).fill('23:59')
      await add.click()
      await expect.poll(() => db.lecture.count({ where: { offeringId: course.offering } })).toBe(1)
      const lecture = await db.lecture.findFirstOrThrow({ where: { offeringId: course.offering } })
      expect([lecture.day, lecture.startTime, lecture.endTime].map((value) => value.toISOString())).toEqual([
        `${day}T00:00:00.000Z`, '1970-01-01T00:15:00.000Z', '1970-01-01T23:59:00.000Z',
      ])
      await page.goto(`/admin/lectures/${lecture.id}`)
      await expect(page.getByText(formatDay(day).replace(/\s/g, ' ')).first()).toBeVisible()
      await expect(page.getByText(formatSlot({ start: '00:15', end: '23:59' }).replace(/\s/g, ' ')).first()).toBeVisible()

      const { studentId, id: membershipId } = await db.classMembership.findFirstOrThrow({
        where: { student: { phoneNumber: course.student.phoneNumber } },
      })
      await page.goto(`/admin/students/${studentId}`)
      const left = page.getByRole('button', { name: messages.academics.action.left }).first()
      await ready(left)
      await left.click()
      const dialog = page.getByRole('dialog')
      // Today and the last day that can be chosen are those of Hebron
      const ended = dialog.getByLabel(messages.academics.new.endDate)
      await expect(ended).toHaveValue(today())
      await expect(ended).toHaveAttribute('max', today())
      await dialog.getByRole('textbox', { name: messages.academics.new.reason }).fill('سفر')
      await dialog.getByRole('button', { name: messages.academics.action.left }).click()
      await expect(dialog).toHaveCount(0)
      const { endedOn } = await db.classMembership.findUniqueOrThrow({ where: { id: membershipId } })
      expect(endedOn?.toISOString()).toBe(`${today()}T00:00:00.000Z`)
    })
  })
}
