import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminOfferingPage from '@/app/admin/offerings/[id]/page'
import AdminSheetPage from '@/app/admin/offerings/[id]/sheet/page'
import TeacherOfferingPage from '@/app/teacher/offerings/[id]/page'
import TeacherSheetPage from '@/app/teacher/offerings/[id]/sheet/page'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { getOfferingSheets } from '@/lib/lectures'
import { klass, member, unchanged, user, year, type TestClass } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { lecture, markAsMistake, onDays, teach } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => '/teacher/offerings',
}))

const texts = messages.lectures.sheet
const NOW = { day: '2030-11-20', time: '12:00' }

let teacher: string, stranger: string, former: string
let a: TestClass, b: TestClass
let offeringId: string, otherOffering: string, emptyOffering: string
/** Names with their number, in the order in which they were created */
const names: Record<string, string> = {}

async function student(name: string, ...more: Parameters<typeof member> extends [string, ...infer Rest] ? Rest : never) {
  const userId = await user('STUDENT', name)
  names[name] = (await db.user.findUniqueOrThrow({ where: { id: userId } })).fullName
  return { userId, ...(await member(userId, ...more)) }
}

beforeAll(async () => {
  const y = await year(2030)
  a = await klass(y, 1, ['فقه@1', 'نحو@1', 'سيرة@1'])
  ;[offeringId, otherOffering, emptyOffering] = a.all
  // The same offering with a second class
  b = await klass(y, 1, ['فقه@1'], { 'فقه@1': offeringId })
  ;[teacher, stranger, former] = [await user('TEACHER', 'Teacher'), await user('TEACHER', 'Stranger'), await user('TEACHER', 'Former')]
  await teach(offeringId, teacher)
  await teach(emptyOffering, teacher)
  await teach(otherOffering, stranger)
  const ended = await teach(offeringId, former)
  await db.teacherAssignment.update({ where: { id: ended.id }, data: { endedOn: new Date('2030-10-01'), endedById: teacher } })

  const own = [offeringId]
  await student('يوسف', a, own, '2030-09-01')
  // Beside "احمد", not after all other names
  await student('أحمد', a, own, '2030-09-01')
  await student('بدر', b, own, '2030-09-01')
  // On the lists until 10 October, and not a student of today
  await student('خالد', a, own, '2030-09-01', { leftOn: '2030-10-10' })
  const wrong = await student('زيد', a, own, '2030-09-01')
  const off = await student('سعيد', a, own, '2030-09-01')
  await db.user.update({ where: { id: off.userId }, data: { deactivatedAt: new Date('2030-10-08T12:00:00Z') } })
  await student('غريب', a, [otherOffering], '2030-09-01')

  await onDays(offeringId, '2030-10-05', '2030-10-12', '2030-10-19', '2030-12-07')
  await lecture(offeringId, '2030-12-07 12:00-13:00')
  await lecture(offeringId, '2030-10-26 10:00-11:00', { status: 'CANCELLED' })
  await lecture(offeringId, '2030-11-02 10:00-11:00', { status: 'MISTAKE' })
  await onDays(otherOffering, '2030-11-09')
  await markAsMistake(wrong.id)
})
beforeEach(clearCookies)

type Query = Record<string, string>
const props = (id: string, query: Query = {}) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })

describe('the sheet of a month', () => {
  it('has a column for each lecture that takes place, and the lists of its students by class in Arabic order', async () => {
    const found = await getOfferingSheets(teacher, offeringId, { month: '2030-10' }, NOW)
    expect(found).toEqual({
      subject: 'فقه', semester: 'FIRST', year: '2030-2031', kind: 'attendance', month: '2030-10', months: ['2030-10', '2030-12'],
      sheets: [
        {
          className: a.name,
          columns: ['2030-10-05', '2030-10-12', '2030-10-19'].map((day) => ({ day, start: null })),
          students: [
            { name: names['أحمد'], listed: [true, true, true] },
            { name: names['خالد'], listed: [true, false, false] },
            { name: names['سعيد'], listed: [true, false, false] },
            { name: names['يوسف'], listed: [true, true, true] },
          ],
        },
        { className: b.name, columns: expect.any(Array), students: [{ name: names['بدر'], listed: [true, true, true] }] },
      ],
    })
    // Admin gets the same
    expect(await getOfferingSheets(null, offeringId, { month: '2030-10' }, NOW)).toEqual(found)
  })

  it('takes the present month, the next one or the last one when the address has none with a lecture', async () => {
    const monthOn = async (day: string, query: Query = {}) => (await getOfferingSheets(null, offeringId, query, { day, time: '12:00' }))!.month
    expect(await monthOn('2030-09-10')).toBe('2030-10')
    expect(await monthOn('2030-10-31')).toBe('2030-10')
    // The lecture of November is a mistake
    for (const month of ['2030-11', 'x', "2030-10' OR true --", '']) expect(await monthOn('2030-11-20', { month })).toBe('2030-12')
    expect(await monthOn('2031-05-01')).toBe('2030-12')
  })

  it('has the time only when a day has two lectures', async () => {
    const found = await getOfferingSheets(null, offeringId, { month: '2030-12' }, NOW)
    expect(found!.sheets[0].columns).toEqual([{ day: '2030-12-07', start: '10:00' }, { day: '2030-12-07', start: '12:00' }])
  })

  it('goes on with another sheet when the lectures are too many for the paper', async () => {
    const days = Array.from({ length: 13 }, (_, i) => `2031-01-${String(i + 1).padStart(2, '0')}`)
    await onDays(otherOffering, ...days)
    const found = await getOfferingSheets(null, otherOffering, { month: '2031-01' }, NOW)
    expect(found!.sheets.map(({ className, columns }) => [className, columns.length])).toEqual([[a.name, 7], [a.name, 6]])
    expect(found!.sheets.flatMap(({ columns }) => columns.map(({ day }) => day))).toEqual(days)
  })

  it('says that there is no lecture', async () => {
    expect(await getOfferingSheets(teacher, emptyOffering, {}, NOW)).toMatchObject({ month: null, months: [], sheets: [] })
    await logIn(teacher)
    const page = renderToStaticMarkup(await TeacherSheetPage(props(emptyOffering)))
    expect(page).toContain(messages.lectures.noLectures)
    expect(page).not.toContain(`>${texts.print}</button>`)
    expect(page).toContain(messages.emptyHint.adminAddsLectures)
    expect(page).not.toContain('/lectures/weekly')
    await logInAs('ADMIN')
    expect(renderToStaticMarkup(await AdminSheetPage(props(emptyOffering)))).toContain(`"/admin/offerings/${emptyOffering}/lectures/weekly"`)
  })
})

describe('the sheet for signatures', () => {
  it('has the students of today', async () => {
    const found = await getOfferingSheets(teacher, offeringId, { kind: 'signatures' }, NOW)
    expect(found!.sheets).toEqual([
      { className: a.name, columns: [], students: [{ name: names['أحمد'], listed: [] }, { name: names['يوسف'], listed: [] }] },
      { className: b.name, columns: [], students: [{ name: names['بدر'], listed: [] }] },
    ])
  })
})

describe('the pages of the sheets', () => {
  it.each([
    ['admin', AdminSheetPage, () => logInAs('ADMIN')],
    ['the teacher', TeacherSheetPage, () => logIn(teacher)],
  ])('have names and class only, and change nothing: %s', async (_, Page, enter) => {
    await enter()
    expect(renderToStaticMarkup(await Page(props(offeringId)))).toContain(`>${texts.print}</button>`)
    for (const query of [{ month: '2030-10' }, { kind: 'signatures' }] as Query[]) {
      const page = await unchanged(async () => renderToStaticMarkup(await Page(props(offeringId, query))))
      for (const name of ['أحمد', 'بدر', 'يوسف']) expect(page).toContain(names[name])
      expect(page).not.toContain(names['غريب'])
      expect(page).not.toContain(names['زيد'])
      expect(page).not.toContain('0599000000')
      expect(findSecrets(page)).toEqual([])
      // Only the ID of the offering, in the links
      const ids = page.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g)!
      expect([...new Set(ids)]).toEqual([offeringId])
    }
  })

  it('explain the mark below each sheet that has it', async () => {
    await logIn(teacher)
    const page = async (query: Query) => renderToStaticMarkup(await TeacherSheetPage(props(offeringId, query)))
    // Only the first class has students who left
    expect((await page({ month: '2030-10' })).split(texts.notListed)).toHaveLength(2)
    expect(await page({ month: '2030-10' })).toMatch(new RegExp(`${texts.notListed}</p></section>`))
    expect(await page({ kind: 'signatures' })).not.toContain(texts.notListed)
  })

  it('open only for admin and for a teacher with an open assignment', async () => {
    const teacherPage = (id = offeringId) => redirectOf(() => TeacherSheetPage(props(id)))
    const adminPage = () => redirectOf(() => AdminSheetPage(props(offeringId)))
    for (const id of [stranger, former]) {
      await logIn(id)
      expect(await teacherPage()).toBe('/403')
      expect(await adminPage()).toBe('/403')
      for (const kind of ['attendance', 'signatures']) expect(await getOfferingSheets(id, offeringId, { kind }, NOW)).toBeNull()
    }
    await logIn(teacher)
    expect(await teacherPage(otherOffering)).toBe('/403')
    expect(await teacherPage('x')).toBe('/403')
    expect(await adminPage()).toBe('/403')
    await logInAs('ADMIN')
    expect(await teacherPage()).toBe('/403')
    await logInAs('STUDENT')
    expect([await teacherPage(), await adminPage()]).toEqual(['/403', '/403'])
    clearCookies()
    expect([await teacherPage(), await adminPage()]).toEqual(['/login', '/login'])
  })

  it('have a link on the page of the offering', async () => {
    await logIn(teacher)
    expect(renderToStaticMarkup(await TeacherOfferingPage(props(offeringId)))).toContain(`"/teacher/offerings/${offeringId}/sheet"`)
    await logInAs('ADMIN')
    expect(renderToStaticMarkup(await AdminOfferingPage(props(offeringId)))).toContain(`"/admin/offerings/${offeringId}/sheet"`)
  })
})
