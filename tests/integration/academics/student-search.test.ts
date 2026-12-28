import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { searchStudentsAction } from '@/app/actions/class-students'
import AddStudentsPage from '@/app/admin/classes/[id]/students/add/page'
import { getAddStudentsPage } from '@/lib/academics'
import { readClassSearch, readStudentSearch } from '@/lib/accounts'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { klass, member, user, year, type TestClass } from './world'

const run = (id: string) => () =>
  AddStudentsPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) })
const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(clearCookies)

let room: TestClass
let inClass: string

beforeAll(async () => {
  room = await klass(await year(2093), 1, ['فقه@1', 'نحو@2'])
  inClass = await student('سلمى الطالبة', '0591112233')
  await member(inClass, room, [], '2093-09-01')
  await student('سمير التميمي', '0594445566')
  for (let i = 0; i < 2; i++) await student('متشابه الاسم', '0590000000')
  const gone = await student('متوقف الحساب', '0590000000')
  await db.user.update({ where: { id: gone }, data: { deactivatedAt: new Date() } })
})

async function student(fullName: string, phoneNumber: string) {
  const id = await user('STUDENT')
  await db.user.update({ where: { id }, data: { fullName, phoneNumber } })
  return id
}

const found = async (search: string) => (await getAddStudentsPage(room.id, {}, search))!.students

describe('the student search', () => {
  it.each(['التميمي', '4445', '٤٤٤٥'])('finds by %s', async (search) => {
    expect((await found(search)).map((s) => s.name)).toEqual(['سمير التميمي'])
  })

  it('finds a name without hamza, and the lists stay in Arabic order', async () => {
    for (const name of ['احمد همزة ب', 'أحمد همزة أ', 'بلال همزة']) await student(name, '0590000000')
    expect((await found('احمد همزه')).map((s) => s.name)).toEqual(['أحمد همزة أ', 'احمد همزة ب'])
    expect((await found('همزة')).map((s) => s.name)).toEqual(['أحمد همزة أ', 'احمد همزة ب', 'بلال همزة'])
  })

  it('lists the active students without a search, and every one by name', async () => {
    const names = (await found('')).map((s) => s.name)
    expect(names).toContain('سمير التميمي')
    expect(names).not.toContain('متوقف الحساب')
    expect(await found('متوقف')).toMatchObject([{ active: false }])
  })

  it('returns no phone number, and the end of the ID number only for equal names', async () => {
    const all = await found('')
    for (const s of all) expect(Boolean(s.idLast4)).toBe(s.name === 'متشابه الاسم')
    expect(findSecrets(all)).toEqual([])
    // Without the IDs, which are random and can have these digits too
    expect(JSON.stringify(all.map((s) => ({ ...s, id: '' })))).not.toContain('059')
  })

  it('marks who is in the class already, and chooses the subjects whose semester has not ended', async () => {
    const data = (await getAddStudentsPage(room.id, {}, 'سلمى'))!
    expect(data.students).toMatchObject([{ id: inClass, inClass: true }])
    expect(data.subjects.map((s) => [s.subject, s.ended])).toEqual([
      ['فقه', false],
      ['نحو', false],
    ])
  })
})

describe('searching', () => {
  itIsOnlyForAdmins(
    () => searchStudentsAction(form({ classId: room.id, search: 'x' })),
    async () => expect(await readStudentSearch(room.id)).toBe('')
  )

  it('keeps the text in a cookie and out of the address', async () => {
    await logInAs('ADMIN')
    // On the first page there is no redirect, so the chosen students stay in the form
    const to = await redirectOf(() => searchStudentsAction(form({ classId: room.id, search: '0594445566' })))
    expect(to).toBeNull()
    expect(await readStudentSearch(room.id)).toBe('0594445566')
    expect(await readClassSearch(room.id)).toBe('')
    await searchStudentsAction(form({ classId: room.id, search: 'سلمى', list: '1' }))
    expect(await readClassSearch(room.id)).toBe('سلمى')
    await searchStudentsAction(form({ classId: room.id, search: 'x', all: '1' }))
    expect(await readStudentSearch(room.id)).toBe('')
  })

  it('goes back to the first page of results', async () => {
    await logInAs('ADMIN')
    const to = await redirectOf(() => searchStudentsAction(form({ classId: room.id, search: 'س', page: '2' })))
    expect(to).toBe(`/admin/classes/${room.id}/students/add`)
  })
})

describe('the page for adding students', () => {
  itIsOnlyForAdmins(() => run(room.id)())

  it('fills in today as the start date', async () => {
    await logInAs('ADMIN')
    const html = renderToStaticMarkup(await run(room.id)())
    expect(html).toContain(messages.academics.pages.inThisClass)
    expect(html).toMatch(/type="date"[^>]*value="\d{4}-\d{2}-\d{2}"/)
  })

  it('shows "not found" for another ID', async () => {
    await logInAs('ADMIN')
    await expect(run('x')()).rejects.toMatchObject({ digest: expect.stringContaining('404') })
  })
})
