import { clearCookies } from '../setup/next-mocks'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import SingleSubjectPage from '@/app/admin/students/[id]/subjects/add/page'
import { getSingleSubjectPage } from '@/lib/academics'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { klass, member, passed, user, year, type TestClass } from './world'

const run = (id: string) => () =>
  SingleSubjectPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) })

beforeEach(clearCookies)

let student: string
let current: string
let before: TestClass
let own: TestClass
let other: TestClass

beforeAll(async () => {
  const earlier = await year(2020)
  current = await year(2021)
  before = await klass(earlier, 1, ['فقه@1'])
  own = await klass(current, 2, ['نحو@1'])
  other = await klass(current, 3, ['فقه@1', 'تفسير@1'])
  student = await user('STUDENT', 'طالبة المادة')
  await passed(student, (await member(student, before, [before.o['فقه@1']], '2020-09-01')).id)
  await member(student, own, [own.o['نحو@1']], '2021-09-01')
})

describe('the page for one subject', () => {
  itIsOnlyForAdmins(() => run(student)())

  it('offers each offering only with the classes that it serves, without what the student has', async () => {
    const { choices } = (await getSingleSubjectPage(student, { year: current }))!
    expect(choices.map((c) => [c.subject, c.className])).toEqual([
      ['تفسير', other.name],
      ['فقه', other.name],
    ])
    expect(findSecrets(choices)).toEqual([])
  })

  it('has no counted year when no rule gives one, and the year of the rule for a repeat', async () => {
    const { choices } = (await getSingleSubjectPage(student, { year: current }))!
    expect(choices).toMatchObject([
      { rule: null, earlier: [] },
      { rule: 1, earlier: [{ id: before.id, name: before.name, studyYear: 1, year: { name: '2020-2021' } }] },
    ])
  })

  it('can be limited to one subject', async () => {
    const { id } = await db.subject.findFirstOrThrow({ where: { name: 'فقه' } })
    const { choices } = (await getSingleSubjectPage(student, { year: current, subject: id }))!
    expect(choices).toHaveLength(1)
  })

  it('offers the subject that is replaced again, for another class', async () => {
    const enrollment = await db.enrollment.findFirstOrThrow({
      where: { studentId: student, offeringId: own.o['نحو@1'] },
    })
    const data = (await getSingleSubjectPage(student, { year: current, replace: enrollment.id }))!
    expect(data.replaced).toEqual({ id: enrollment.id, subject: 'نحو' })
    // An enrollment of another student cannot be named here
    const other = await user('STUDENT')
    expect((await getSingleSubjectPage(other, { year: current, replace: enrollment.id }))!.replaced).toBeUndefined()
  })

  it('shows the note about the earlier class and its academic year (8.7)', async () => {
    await logInAs('ADMIN')
    const html = renderToStaticMarkup(
      await SingleSubjectPage({ params: Promise.resolve({ id: student }), searchParams: Promise.resolve({ year: current }) })
    )
    const note = html.slice(html.indexOf(`${messages.academics.note.takenBefore}: `))
    expect(note.startsWith(`${messages.academics.note.takenBefore}: ${before.name}`)).toBe(true)
    expect(note.slice(0, note.indexOf('</span>'))).toContain('2020-2021')
  })

  it('shows "not found" for another ID', async () => {
    await logInAs('ADMIN')
    await expect(run('x')()).rejects.toMatchObject({ digest: expect.stringContaining('404') })
  })
})
