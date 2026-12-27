import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { searchOfferingStudentsAction } from '@/app/actions/offerings'
import OfferingPage from '@/app/teacher/offerings/[id]/page'
import RecitationPage from '@/app/teacher/offerings/[id]/students/[studentId]/recitation/page'
import OfferingsPage from '@/app/teacher/offerings/page'
import { readOfferingSearch } from '@/lib/accounts'
import { db } from '@/lib/db'
import { formatDay, messages } from '@/lib/i18n'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { klass, member, user, year, type TestClass } from './world'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}))

const texts = messages.academics
const NOBODY = '00000000-0000-4000-8000-000000000000'

beforeEach(clearCookies)

let teacher: string
let admin: string
let own: TestClass
let student: string
let outsider: string

beforeAll(async () => {
  teacher = await user('TEACHER')
  admin = await user('ADMIN')
  own = await klass(await year(2024), 1, ['فقه@1', 'سيرة@1'])
  await db.teacherAssignment.create({
    data: { offeringId: own.o['فقه@1'], teacherId: teacher, startedById: admin, startedOn: new Date('2024-09-01') },
  })
  student = await user('STUDENT', 'طالب المعلم')
  await member(student, own, own.all, '2024-09-01')
  outsider = await user('STUDENT', 'طالب آخر')
  await member(outsider, own, [own.o['سيرة@1']], '2024-09-01')
})

const offeringPage = (id: string, query: Record<string, string> = {}) => () =>
  OfferingPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) })
const recitationPage = (id: string, studentId: string) => () =>
  RecitationPage({ params: Promise.resolve({ id, studentId }) })
const html = async (page: () => Promise<React.ReactNode>) => renderToStaticMarkup(await page())
const list = () => OfferingsPage({ searchParams: Promise.resolve({}) })
const pages = () => [list, offeringPage(own.o['فقه@1']), recitationPage(own.o['فقه@1'], student)]

describe('the pages of a teacher', () => {
  it('are refused to every other role and to a visitor', async () => {
    for (const role of ['ADMIN', 'STUDENT'] as const) {
      await logInAs(role)
      for (const page of pages()) expect(await redirectOf(page)).toBe('/403')
    }
    clearCookies()
    for (const page of pages()) expect(await redirectOf(page)).toBe('/login')
  })

  it('give the same answer for a wrong ID, another offering and a student who is not in this one', async () => {
    await logIn(teacher)
    const offering = own.o['فقه@1']
    for (const page of [
      offeringPage(own.o['سيرة@1']),
      offeringPage(NOBODY),
      offeringPage('not-an-id'),
      recitationPage(own.o['سيرة@1'], student),
      recitationPage(offering, outsider),
      recitationPage(offering, NOBODY),
      recitationPage(offering, 'not-an-id'),
    ]) {
      expect(await redirectOf(page)).toBe('/403')
    }
    await logInAs('TEACHER')
    expect(await redirectOf(offeringPage(offering))).toBe('/403')
    expect(await html(list)).toContain(texts.note.noAssignments)
  })

  it('show the own offering with its students, and nothing about other subjects or accounts', async () => {
    await logIn(teacher)
    const listed = await html(list)
    expect(listed).toContain('فقه')
    expect(listed).toContain(own.name)
    expect(listed).toContain('عدد الطلاب: 1')
    const page = await html(offeringPage(own.o['فقه@1']))
    expect(page).toContain('طالب المعلم')
    expect(page).not.toContain('طالب آخر')
    for (const body of [listed, page, await html(recitationPage(own.o['فقه@1'], student))]) {
      expect(body).not.toContain('سيرة')
      expect(findSecrets(body)).toEqual([])
      expect(body).not.toContain('0599000000')
    }
  })

  it('keep the searched name out of the address, for this offering only', async () => {
    await logIn(teacher)
    const id = own.o['فقه@1']
    const search = (text: string, classId = '') => {
      const form = new FormData()
      for (const [name, value] of Object.entries({ offeringId: id, search: text, class: classId })) form.set(name, value)
      return redirectOf(() => searchOfferingStudentsAction(form))
    }
    expect(await search('المعلم')).toBe(`/teacher/offerings/${id}`)
    expect(await html(offeringPage(id))).toContain('طالب المعلم')
    expect(await readOfferingSearch(own.o['سيرة@1'])).toBe('')
    expect(await search('لا أحد', own.id)).toBe(`/teacher/offerings/${id}?class=${own.id}`)
    expect(await html(offeringPage(id, { class: own.id }))).toContain(texts.new.nothingFound)
    expect(await search('')).toBe(`/teacher/offerings/${id}`)
    expect(await html(offeringPage(id))).toContain('طالب المعلم')
  })

  it('shows the result in use, and no form after a pass', async () => {
    await logIn(teacher)
    const page = recitationPage(own.o['فقه@1'], student)
    expect(await html(page)).toContain(texts.new.noRecitation)
    expect(await html(page)).toContain(texts.pages.recordRecitation)
    await db.year3Recitation.create({
      data: {
        id: crypto.randomUUID(), studentId: student, result: 'PASSED', recitedOn: new Date('2025-01-10'),
        recordedById: admin, createdAt: new Date(),
      },
    })
    const after = await html(page)
    expect(after).toContain(texts.recitation.PASSED)
    expect(after).toContain(formatDay('2025-01-10'))
    expect(after).not.toContain(texts.pages.recordRecitation)
  })
})
