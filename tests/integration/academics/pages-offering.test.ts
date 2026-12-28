import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { searchTeachersAction } from '@/app/actions/offerings'
import OfferingPage from '@/app/admin/offerings/[id]/page'
import { getOfferingPage, hebronDay } from '@/lib/academics'
import { readTeacherSearch } from '@/lib/accounts'
import { db } from '@/lib/db'
import { adminGrades } from '@/lib/db/queries/grade-pages'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { klass, member, user, year, type TestClass } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

const texts = messages.academics
const run = (id: string, query: Record<string, string> = {}) => () =>
  OfferingPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })
const open = async (id: string) => renderToStaticMarkup(await run(id)())

beforeEach(clearCookies)

let room: TestClass
let offering: string
let admin: string

beforeAll(async () => {
  room = await klass(await year(2097), 2, ['تفسير@1'])
  offering = room.o['تفسير@1']
  admin = await user('ADMIN', 'مدير')
})

async function assign(name: string, startedOn: string, endedOn?: string) {
  const teacherId = await user('TEACHER', name)
  // The exact name, without the number that the helper adds
  await db.user.update({ where: { id: teacherId }, data: { fullName: name } })
  const end = endedOn ? { endedOn: new Date(endedOn), endedById: admin } : {}
  await db.teacherAssignment.create({
    data: { offeringId: offering, teacherId, startedOn: new Date(startedOn), startedById: admin, ...end },
  })
  return teacherId
}

const searchForm = (fields: Record<string, string>) => {
  const form = new FormData()
  for (const [key, value] of Object.entries({ offeringId: offering, ...fields })) form.set(key, value)
  return form
}

describe('the page of an offering', () => {
  itIsOnlyForAdmins(() => run(offering)())

  it('notes that there is no teacher, and fills in today as the start date', async () => {
    await logInAs('ADMIN')
    const html = await open(offering)
    expect(html).toContain(texts.note.noTeacher)
    expect(html).toContain(`value="${hebronDay(new Date())}"`)
    expect(html).toContain(texts.new.noStudentsInOffering)
    expect(html).toContain(room.name)
  })

  it('shows open and ended assignments with their dates, and inactive teachers', async () => {
    const current = await assign('معلم حالي', '2026-01-10')
    await assign('معلم سابق', '2025-01-10', '2025-03-10')
    await db.user.update({ where: { id: current }, data: { deactivatedAt: new Date() } })
    const data = (await getOfferingPage(offering, ''))!
    expect(data.teachers).toMatchObject([{ name: 'معلم حالي', active: false, startedOn: '2026-01-10' }])
    expect(data.ended).toMatchObject([{ name: 'معلم سابق', startedOn: '2025-01-10', endedOn: '2025-03-10' }])
    // The one who is assigned cannot be chosen again, the one who left can
    const names = data.choices.map((c) => c.name)
    expect(names).toContain('معلم سابق')
    expect(names).not.toContain('معلم حالي')
    expect(findSecrets(data)).toEqual([])
    await logInAs('ADMIN')
    const html = await open(offering)
    for (const text of [texts.note.noActiveTeacher, texts.inactive, texts.pages.endedAssignments]) {
      expect(html).toContain(text)
    }
  })

  it('lists the students with their class, 20 per page, ended enrollments after the others (grades 13.4)', async () => {
    for (let i = 10; i < 32; i++) {
      const student = await user('STUDENT', `طالب ${i} رقم`)
      await member(student, room, [offering], '2097-09-01')
    }
    const gone = await user('STUDENT', 'طالب غادر')
    await member(gone, room, [offering], '2097-09-01', { leftOn: '2097-10-01' })
    const page = async (number: number) => (await adminGrades(db, offering, number, new Date()))!
    const first = await page(1)
    expect([first.students.length, first.pages]).toEqual([20, 2])
    expect(first.students[0]).toMatchObject({ name: expect.stringContaining('طالب 10 '), className: room.name, active: true })
    expect(Object.keys(first.students[0]).sort()).toEqual(['active', 'className', 'name', 'recitation', 'row'])
    const { students } = await page(2)
    expect(students.map((student) => student.row.state)).toEqual(['NOT_READY', 'NOT_READY', 'ENDED'])
    expect(students[2].name).toContain('طالب غادر')
  })

  it('searches teachers by name or phone, and keeps the text out of the address', async () => {
    await assign('فلان', '2025-01-10', '2025-02-10')
    await assign('إيمان', '2025-01-10', '2025-02-10')
    expect((await getOfferingPage(offering, 'ايمان'))!.choices.map((c) => c.name)).toEqual(['إيمان'])
    await logInAs('ADMIN')
    const url = await redirectOf(() => searchTeachersAction(searchForm({ search: 'فلان' })))
    expect(url).toBe(`/admin/offerings/${offering}`)
    expect(await readTeacherSearch()).toBe('فلان')
    expect((await getOfferingPage(offering, 'فلان'))!.choices.map((c) => c.name)).toEqual(['فلان'])
    await redirectOf(() => searchTeachersAction(searchForm({ search: 'فلان', all: '1' })))
    expect(await readTeacherSearch()).toBe('')
  })

  it('says that no other teacher is left, and "no results" only after a search', async () => {
    const own = await klass(await year(2095), 2, ['سيرة@1'])
    const everybody = await db.user.findMany({ where: { role: 'TEACHER' }, select: { id: true } })
    expect(everybody.length).toBeGreaterThan(0)
    await db.teacherAssignment.createMany({
      data: everybody.map(({ id }) => ({ offeringId: own.all[0], teacherId: id, startedOn: new Date('2026-01-10'), startedById: admin })),
    })
    await logInAs('ADMIN')
    const empty = await open(own.all[0])
    expect(empty).toContain(texts.pages.noOtherTeacher)
    expect(empty).not.toContain(texts.new.nothingFound)
    // Nothing to choose, so no field and no button that can only fail
    const form = ['name="search"', 'name="startedOn"']
    for (const part of form) expect(empty).not.toContain(part)
    await redirectOf(() => searchTeachersAction(searchForm({ search: 'لا أحد' })))
    const searched = await open(own.all[0])
    expect(searched).toContain(texts.new.nothingFound)
    expect(searched).not.toContain(texts.pages.noOtherTeacher)
    // The search stays, for another try
    expect(form.map((part) => searched.includes(part))).toEqual([true, false])
  })

  it('leads to "not found" for a search with an ID that is none', async () => {
    await logInAs('ADMIN')
    for (const offeringId of ['//evil.example', '']) {
      const form = searchForm({ search: 'x' })
      form.set('offeringId', offeringId)
      expect(await redirectOf(() => searchTeachersAction(form))).toBe('/admin/offerings/unknown')
    }
  })

  it('shows the end of the ID number only for equal names', async () => {
    await assign('متشابه', '2025-01-10', '2025-02-10')
    await assign('متشابه', '2025-01-10', '2025-02-10')
    const { choices } = (await getOfferingPage(offering, ''))!
    for (const choice of choices) expect(Boolean(choice.idLast4)).toBe(choice.name === 'متشابه')
  })

  it.each(['x', '00000000-0000-4000-8000-000000000000'])('shows "not found" for %s', async (id) => {
    await logInAs('ADMIN')
    await expect(open(id)).rejects.toMatchObject({ digest: expect.stringContaining('404') })
  })
})

describe('searching teachers', () => {
  itIsOnlyForAdmins(
    () => searchTeachersAction(searchForm({ search: 'x' })),
    async () => expect(await readTeacherSearch()).toBe('')
  )
})
