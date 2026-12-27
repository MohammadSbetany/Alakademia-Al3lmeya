import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import ClassPage from '@/app/student/classes/[id]/page'
import ClassesPage from '@/app/student/classes/page'
import { endMembership } from '@/lib/academics'
import { messages } from '@/lib/i18n'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { at, klass, member, passed, saved, user, year, type TestClass } from './world'

const texts = messages.academics
const NOBODY = '00000000-0000-4000-8000-000000000000'
const REASON = 'سبب سري'

beforeEach(clearCookies)

let student: string
let old: TestClass
let current: TestClass
let others: TestClass

beforeAll(async () => {
  const admin = await user('ADMIN', 'المسجل')
  old = await klass(await year(2023), 1, ['فقه@1'])
  const now = await year(2024)
  current = await klass(now, 1, ['فقه@1', 'نحو@1'])
  others = await klass(now, 2, ['سيرة@1'])
  student = await user('STUDENT', 'صاحب الصفحة')
  const first = await member(student, old, old.all, '2023-09-01')
  await saved(endMembership(at(admin, '2024-03-01'), { membershipId: first.id, kind: 'REMOVED', reason: REASON, endedOn: '2024-03-01' }))
  await passed(student, (await member(student, current, [current.o['فقه@1']], '2024-09-01')).id)
  await member(await user('STUDENT', 'طالب آخر'), others, others.all, '2024-09-01')
})

const classPage = (id: string) => () => ClassPage({ params: Promise.resolve({ id }) })
const html = async (page: () => Promise<React.ReactNode>) => renderToStaticMarkup(await page())
const pages = () => [ClassesPage, classPage(current.id)]

/** Nothing of the action, the recorder or another student is in the page */
function expectOwnOnly(body: string) {
  for (const secret of [REASON, 'المسجل', 'طالب آخر', others.name, 'سيرة', texts.endKind.REMOVED, '0599000000']) {
    expect(body).not.toContain(secret)
  }
  expect(findSecrets(body)).toEqual([])
}

describe('the class pages of a student', () => {
  it('are refused to every other role and to a visitor', async () => {
    for (const role of ['ADMIN', 'TEACHER'] as const) {
      await logInAs(role)
      for (const page of pages()) expect(await redirectOf(page)).toBe('/403')
    }
    clearCookies()
    for (const page of pages()) expect(await redirectOf(page)).toBe('/login')
  })

  it('list the own classes, the newest year first, each with one label', async () => {
    await logIn(student)
    const body = await html(ClassesPage)
    expect(body.indexOf(current.name)).toBeGreaterThan(-1)
    expect(body.indexOf(current.name)).toBeLessThan(body.indexOf(old.name))
    expect(body).toContain(texts.status.PASSED)
    expect(body).toContain(texts.status.LEFT)
    expectOwnOnly(body)
  })

  it('show the subjects of one own class, and nothing for another ID', async () => {
    await logIn(student)
    const body = await html(classPage(current.id))
    expect(body).toContain('فقه')
    expect(body).not.toContain('نحو')
    expectOwnOnly(body)
    for (const id of [others.id, NOBODY, 'not-an-id']) expect(await redirectOf(classPage(id))).toBe('/403')
  })

  it('say so when there is no class yet', async () => {
    await logInAs('STUDENT')
    expect(await html(ClassesPage)).toContain(texts.note.noClasses)
  })
})
