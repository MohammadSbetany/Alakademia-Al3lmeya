import { clearCookies, redirectOf } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import ClassPage from '@/app/student/classes/[id]/page'
import ClassesPage from '@/app/student/classes/page'
import SubjectsPage from '@/app/student/subjects/page'
import { endMembership } from '@/lib/academics'
import { db } from '@/lib/db'
import { fillText, formatDay, messages } from '@/lib/i18n'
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
const pages = () => [ClassesPage, classPage(current.id), SubjectsPage]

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

describe('the current subjects of a student', () => {
  it('are by semester, with the class, a repeat, the subjects left out and the recitation', async () => {
    // Only the date: the database needs the real timers. The page shows the subjects of today
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-10-10T09:00:00Z') })
    onTestFinished(() => void vi.useRealTimers())
    const admin = await user('ADMIN', 'من سجل التسميع')
    const start = 2030
    const before = await klass(await year(start - 1), 1, ['توحيد@2', 'عقيدة@1'])
    const today = await klass(await year(start), 1, ['توحيد@2', 'حديث@2'])
    const repeating = await user('STUDENT', 'المعيد')
    const first = await member(repeating, before, [before.o['توحيد@2']], `${start - 1}-09-01`)
    await passed(repeating, first.id)
    await member(repeating, today, [today.o['توحيد@2']], `${start}-09-01`)
    await db.year3Recitation.create({
      data: {
        id: crypto.randomUUID(), studentId: repeating, result: 'NOT_PASSED', recitedOn: new Date('2025-01-10'),
        recordedById: admin, createdAt: new Date(),
      },
    })

    await logIn(repeating)
    const body = await html(SubjectsPage)
    expect(body).toContain(texts.semester.SECOND)
    expect(body).toContain(formatDay(`${start + 1}-02-01`))
    expect(body).toContain(formatDay(`${start + 1}-06-30`))
    expect(body).toContain(today.name)
    expect(body).toContain(`${texts.repeat} · ${fillText(texts.pages.counted, { studyYear: texts.studyYear[1] })}`)
    expect(body).toMatch(new RegExp(`${texts.leftOut}</h2>.*عقيدة · ${texts.studyYear[1]}`))
    expect(body).toContain(texts.recitation.NOT_PASSED)
    expect(body).toContain(formatDay('2025-01-10'))
    expect(body).not.toContain('من سجل التسميع')
    expectOwnOnly(body)
  })

  it('say so when there is none', async () => {
    await logInAs('STUDENT')
    expect(await html(SubjectsPage)).toContain(texts.note.noCurrentSubjects)
  })
})
