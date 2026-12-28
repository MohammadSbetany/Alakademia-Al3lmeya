import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import EditClassPage from '@/app/admin/classes/[id]/edit/page'
import ClassPage from '@/app/admin/classes/[id]/page'
import AddSubjectPage from '@/app/admin/classes/[id]/subjects/add/page'
import CreateClassPage from '@/app/admin/classes/create/page'
import ClassesPage from '@/app/admin/classes/page'
import {
  defaultYear, getAddSubjectData, getClassFormData, getClassList, getClassPage, getClassStudents,
} from '@/lib/academics'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { klass, member, subject, user, year } from './world'

const texts = messages.academics
const params = (id: string) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) })
const openList = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await ClassesPage({ searchParams: Promise.resolve(query) }))
const openEdit = async (id: string) => renderToStaticMarkup(await EditClassPage(params(id)))
const addParams = (id: string, query: Record<string, string> = {}) => ({
  ...params(id),
  searchParams: Promise.resolve(query),
})
const openClass = async (id: string) => renderToStaticMarkup(await ClassPage(params(id)))
const openAdd = async (id: string) => renderToStaticMarkup(await AddSubjectPage(addParams(id)))

beforeEach(clearCookies)

describe.each([
  ['the class list', () => ClassesPage({ searchParams: Promise.resolve({}) })],
  ['the form for a new class', () => CreateClassPage()],
  ['the form to edit a class', () => EditClassPage(params('x'))],
  ['the class page', () => ClassPage(params('x'))],
  ['the form to add a subject', () => AddSubjectPage(addParams('x'))],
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
    await subject('عقيدة') // Without a subject on the site there is nothing to choose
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

describe('the page of a class', () => {
  let current: string
  let later: string

  beforeAll(async () => {
    current = await year(2095)
    later = await year(2096)
  })

  it('shows the subjects of each semester with their teachers, and notes a missing one', async () => {
    await logInAs('ADMIN')
    const room = await klass(current, 2, ['تفسير@1', 'حديث@2'])
    const teacher = await user('TEACHER', 'معلم متوقف')
    await db.teacherAssignment.create({
      data: { offeringId: room.o['تفسير@1'], teacherId: teacher, startedOn: new Date('2026-01-01'), startedById: teacher },
    })
    await db.user.update({ where: { id: teacher }, data: { deactivatedAt: new Date() } })
    const html = await openClass(room.id)
    for (const text of ['تفسير', 'حديث', 'معلم متوقف', texts.note.noTeacher, texts.note.noActiveTeacher]) {
      expect(html).toContain(text)
    }
    expect(findSecrets(await getClassPage(room.id))).toEqual([])
  })

  it('offers as next class only the classes of the next study year in a later year', async () => {
    const room = await klass(current, 1, [])
    const fits = await klass(later, 2, [])
    await klass(later, 3, [])
    const sameYear = await klass(current, 2, [])
    const found = await getClassPage(room.id)
    expect(found!.nextClasses.map((c) => c.id)).toContain(fits.id)
    expect(found!.nextClasses.every((c) => c.studyYear === 2 && c.year.id === later)).toBe(true)
    // One that does not fit any more counts as not set
    await db.class.update({ where: { id: room.id }, data: { nextClassId: sameYear.id } })
    expect((await getClassPage(room.id))!.nextClassId).toBeNull()
  })

  it('has no next class in the fourth year', async () => {
    await logInAs('ADMIN')
    const room = await klass(current, 4, [])
    expect(await openClass(room.id)).not.toContain(texts.action.nextClass)
  })

  it('chooses at first only the students with fewer than 3 subjects in the semester', async () => {
    await logInAs('ADMIN')
    const room = await klass(current, 3, ['أ@1', 'ب@1', 'ج@1', 'د@2'])
    const full = await user('STUDENT', 'طالب مكتمل')
    const free = await user('STUDENT', 'طالب آخر')
    await member(full, room, [room.o['أ@1'], room.o['ب@1'], room.o['ج@1']], '2095-09-01')
    await member(free, room, [room.o['أ@1']], '2095-09-01')
    const data = await getAddSubjectData(room.id)
    expect(data!.students.map((s) => [s.id, s.room])).toEqual([
      [free, ['FIRST', 'SECOND']],
      [full, ['SECOND']],
    ])
    // The end of the ID number is there only to tell equal names apart
    expect(data!.students.every((s) => s.idLast4 === undefined)).toBe(true)
    expect(findSecrets(data)).toEqual([])
    expect(data!.taken).toHaveLength(4)
    const html = await openAdd(room.id)
    expect(html).toContain('طالب مكتمل')
    expect(html).toContain(texts.new.selected.replace('{count}', '1'))
  })

  it.each(['x', '00000000-0000-4000-8000-000000000000'])('shows "not found" for %s', async (id) => {
    await logInAs('ADMIN')
    for (const open of [openClass, openAdd]) {
      await expect(open(id)).rejects.toMatchObject({ digest: expect.stringContaining('404') })
    }
  })
})

describe('the students of a class', () => {
  let room: Awaited<ReturnType<typeof klass>>

  beforeAll(async () => {
    room = await klass(await year(2098), 2, ['أدب@1'])
    const named = async (fullName: string, joined: string, leftOn?: string) => {
      const id = await user('STUDENT')
      await db.user.update({ where: { id }, data: { fullName } })
      await member(id, room, [room.o['أدب@1']], joined, { leftOn })
      return id
    }
    for (let i = 10; i < 30; i++) await named(`ياسر ${i}`, '2098-09-01')
    const back = await named('أمل', '2098-09-01', '2098-10-01')
    await member(back, room, [room.o['أدب@1']], '2098-11-01')
    const gone = await named('إياد', '2098-09-01')
    await db.user.update({ where: { id: gone }, data: { deactivatedAt: new Date() } })
  })

  it('are 20 per page in Arabic order, with label, type, subjects and every membership', async () => {
    const first = await getClassStudents(room.id, {}, '')
    expect([first.students.length, first.pages]).toEqual([20, 2])
    expect(first.students.slice(0, 2)).toMatchObject([
      { name: 'أمل', status: 'CURRENT', kind: 'MAIN', subjects: 1 },
      { name: 'إياد', active: false },
    ])
    expect(first.students[0].memberships.map((m) => m.status)).toEqual(['CURRENT', 'LEFT'])
    expect((await getClassStudents(room.id, { page: '2' }, '')).students).toHaveLength(2)
    expect(findSecrets(first)).toEqual([])
  })

  it('can be searched by name, and an empty class says so', async () => {
    for (const search of ['أمل', 'امل']) expect((await getClassStudents(room.id, {}, search)).students).toHaveLength(1)
    await logInAs('ADMIN')
    expect(await openClass(room.id)).toContain(texts.inactive)
    const empty = await klass(await year(2099), 1, [])
    expect(await openClass(empty.id)).toContain(texts.note.noStudentsInClass)
  })
})
