import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import EditClassPage from '@/app/admin/classes/[id]/edit/page'
import CreateClassPage from '@/app/admin/classes/create/page'
import ClassesPage from '@/app/admin/classes/page'
import { defaultYear, getClassFormData, getClassList } from '@/lib/academics'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { klass, subject, user, year } from './world'

const texts = messages.academics
const params = (id: string) => ({ params: Promise.resolve({ id }) })
const openList = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await ClassesPage({ searchParams: Promise.resolve(query) }))
const openEdit = async (id: string) => renderToStaticMarkup(await EditClassPage(params(id)))

beforeEach(clearCookies)

describe.each([
  ['the class list', () => ClassesPage({ searchParams: Promise.resolve({}) })],
  ['the form for a new class', () => CreateClassPage()],
  ['the form to edit a class', () => EditClassPage(params('x'))],
])('%s', (_name, run) => {
  itIsOnlyForAdmins(run)
})

describe('the year that the list shows first', () => {
  const of = (start: number) => ({ startDate: `${start}-09-01`, endDate: `${start + 1}-06-30` })
  // The latest first, as the query gives them
  const years = [of(2028), of(2027), of(2026), of(2025)]

  it.each([
    ['the year that contains today', '2026-10-01', of(2026)],
    ['the next one between two years', '2026-07-15', of(2026)],
    ['the next one before all years', '2020-01-01', of(2025)],
    ['the latest after all years', '2040-01-01', of(2028)],
  ])('is %s', (_case, today, expected) => {
    expect(defaultYear(years, today)).toEqual(expected)
  })

  it('is none without years', () => expect(defaultYear([], '2026-01-01')).toBeUndefined())
})

describe('the classes', () => {
  let old: string
  let current: string

  beforeAll(async () => {
    old = await year(2020)
    current = await year(2090)
    await klass(old, 1, [])
    for (let i = 0; i < 22; i++) await klass(current, i < 21 ? 1 : 2, [])
  })

  it('are 20 per page, of the chosen year and study year', async () => {
    const first = await getClassList({})
    expect([first.academicYearId, first.classes.length, first.pages]).toEqual([current, 20, 2])
    expect((await getClassList({ page: '2' })).classes).toHaveLength(2)
    expect((await getClassList({ page: '99' })).page).toBe(2)
    expect((await getClassList({ studyYear: '2' })).classes).toMatchObject([{ studyYear: 2 }])
    expect((await getClassList({ year: old })).classes).toHaveLength(1)
    expect((await getClassList({ year: 'x', studyYear: '9', page: '-1' })).academicYearId).toBe(current)
  })

  it('are always shown with their study year and academic year', async () => {
    await logInAs('ADMIN')
    const html = await openList({ year: old })
    expect(html).toContain(texts.studyYear[1])
    expect(html).toContain('2020-2021')
    expect(html).toContain('/admin/classes/create')
  })

  it('can have subjects in both semesters from the start', async () => {
    await logInAs('ADMIN')
    const html = renderToStaticMarkup(await CreateClassPage())
    for (const semester of ['FIRST', 'SECOND'] as const) {
      expect(html).toContain(texts.pages.addToSemester.replace('{semester}', texts.semester[semester]))
    }
  })

  it('offer the offerings with their classes and teachers, and no stopped subject', async () => {
    const shared = await klass(current, 3, ['فقه@1'])
    const teacher = await user('TEACHER', 'معلم')
    await db.teacherAssignment.create({
      data: { offeringId: shared.o['فقه@1'], teacherId: teacher, startedOn: new Date('2026-01-01'), startedById: teacher },
    })
    await db.subject.update({ where: { id: await subject('نحو') }, data: { stoppedAt: new Date() } })
    const data = await getClassFormData()
    expect(data.subjects.map((s) => s.name)).toEqual(['فقه'])
    expect(data.offerings).toMatchObject([
      { id: shared.o['فقه@1'], classes: [{ id: shared.id, studyYear: 3 }], teachers: [{ active: true }] },
    ])
    // Nothing about a teacher but the name, and whether the account is active
    expect(Object.keys(data.offerings[0].teachers[0]).sort()).toEqual(['active', 'name'])
    expect(findSecrets(data)).toEqual([])
  })

  it('has the values of the class in the form to edit it', async () => {
    await logInAs('ADMIN')
    const { id, name } = await klass(current, 4, [])
    expect(await openEdit(id)).toContain(`value="${name}"`)
  })

  it.each(['x', '00000000-0000-4000-8000-000000000000'])('shows "not found" for %s', async (id) => {
    await logInAs('ADMIN')
    await expect(openEdit(id)).rejects.toMatchObject({ digest: expect.stringContaining('404') })
  })
})
