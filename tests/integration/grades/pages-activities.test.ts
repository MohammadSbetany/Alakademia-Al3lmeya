// @vitest-environment jsdom
import { clearCookies, redirectOf } from '../setup/next-mocks'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminActivitiesPage from '@/app/admin/offerings/[id]/activities/page'
import { POST } from '@/app/api/offerings/[id]/activities/route'
import TeacherActivitiesPage from '@/app/teacher/offerings/[id]/activities/page'
import { ActivitiesForm } from '@/components/grades/ActivitiesForm'
import { endMembership } from '@/lib/academics'
import { db } from '@/lib/db'
import { activitiesPage } from '@/lib/db/queries/grade-pages'
import { ACTIVITIES } from '@/lib/grades'
import { saveActivities } from '@/lib/grades/activities'
import { fillText, messages } from '@/lib/i18n'
import { at, klass, saved, unchanged } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { browserFetch } from './staff-pages'
import { asTeacher, enter, fill, gradeSchool, gradeStudent, NOW, release, type School } from './world'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh }),
  usePathname: () => '/teacher/offerings',
}))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const texts = messages.grades
const A = 'a@1'
const UNKNOWN = '00000000-0000-4000-8000-000000000000'

let browser: ReturnType<typeof browserFetch>
beforeEach(() => {
  clearCookies()
  refresh.mockReset()
  browser = browserFetch(POST)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function school(students: number) {
  const s = await gradeSchool(students)
  const users = await db.user.findMany({ where: { id: { in: s.students.map((x) => x.id) } } })
  const names = s.students.map(({ id }) => users.find((u) => u.id === id)!.fullName)
  // Distinct names in a known order
  for (const [i, { id }] of s.students.entries()) names[i] = (await db.user.update({ where: { id }, data: { fullName: `طالب ${i} ${s.tag}` } })).fullName
  return { s, names, ids: s.students.map(({ e }) => e[A]) }
}
const load = async (s: School) => (await activitiesPage(db, { id: s.teacher, role: 'TEACHER' }, s.c.o[A], NOW))!
async function open(s: School) {
  await logIn(s.teacher)
  const element = async () => {
    const { percentage, rows } = await load(s)
    return createElement(ActivitiesForm, { offeringId: s.c.o[A], percentage, rows })
  }
  const view = render(await element())
  // As the real refresh: the page gets new rows, and keeps what it holds
  refresh.mockImplementation(() => {
    rerendering = element().then((next) => view.rerender(next))
  })
}
let rerendering: Promise<void> | undefined
const field = (name: string) => screen.getByRole('textbox', { name: `${texts.activities}: ${name}` }) as HTMLInputElement
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } })
const save = () => act(async () => {
  fireEvent.click(screen.getByRole('button', { name: texts.save }))
  await browser.idle()
  await rerendering
})
const stored = async (enrollmentId: string) =>
  (await db.enteredGrade.findFirst({ where: { enrollmentId, examId: null }, orderBy: { number: 'desc' } }))?.value?.toString() ?? null
const has = (text: string) => document.body.textContent!.includes(text)

describe('the pages', () => {
  const page = (Page: typeof TeacherActivitiesPage, id: string) => async () =>
    renderToStaticMarkup(await Page({ params: Promise.resolve({ id }) }))

  it('show all students sorted on one page, for the teacher of the offering and admin (4.6)', async () => {
    const { s, names } = await school(25)
    for (const [who, Page] of [[s.teacher, TeacherActivitiesPage], [s.admin, AdminActivitiesPage]] as const) {
      await logIn(who)
      const html = await unchanged(page(Page, s.c.o[A]))
      const at = [...names].sort().map((name) => html.indexOf(`>${name}<`))
      expect(at.every((x) => x > 0)).toBe(true)
      expect(at).toEqual([...at].sort((a, b) => a - b))
      expect(html).toContain(fillText(texts.withoutGradeCount, { count: 25 }))
      expect(findSecrets(html)).toEqual([])
    }
  })

  it('give nothing to anybody else, and the same answer for a wrong ID (14.3)', async () => {
    const { s } = await school(1)
    const { s: other } = await school(1)
    await logIn(s.teacher)
    for (const id of [other.c.o[A], UNKNOWN, 'x']) expect(await redirectOf(page(TeacherActivitiesPage, id))).toBe('/403')
    expect(await redirectOf(page(AdminActivitiesPage, s.c.o[A]))).toBe('/403')
    await logInAs('STUDENT')
    for (const Page of [TeacherActivitiesPage, AdminActivitiesPage]) expect(await redirectOf(page(Page, s.c.o[A]))).toBe('/403')
    await logInAs('ADMIN')
    expect(await redirectOf(page(TeacherActivitiesPage, s.c.o[A]))).toBe('/403')
    await expect(page(AdminActivitiesPage, UNKNOWN)()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
    clearCookies()
    expect(await redirectOf(page(TeacherActivitiesPage, s.c.o[A]))).toBe('/login')
  })
})

describe('the form, with the real route', () => {
  it('saves Arabic digits and cleared fields, and counts those without a grade (4.3, 4.5 to 4.7)', async () => {
    const { s, names: [a, b, c], ids } = await school(3)
    await enter(s, ids[1], ACTIVITIES, '12')
    await open(s)
    expect([field(a).value, field(b).value]).toEqual(['', '12'])
    expect(has(fillText(texts.withoutGradeCount, { count: 2 }))).toBe(true)
    type(a, '١٧٫٥')
    type(b, '')
    type(c, '0')
    await save()
    expect([await stored(ids[0]), await stored(ids[1]), await stored(ids[2])]).toEqual(['17.5', null, '0'])
    expect(has(texts.saved)).toBe(true)
    expect(has(fillText(texts.withoutGradeCount, { count: 1 }))).toBe(true)
    expect(field(a).value).toBe('١٧٫٥')
    // Nothing changed, so nothing is sent again
    await save()
    expect(browser.sent).toHaveLength(1)
  })

  it('searches, filters those without a grade, and keeps what was typed (4.6)', async () => {
    const { s, names: [a, b], ids } = await school(2)
    await enter(s, ids[1], ACTIVITIES, '10')
    await open(s)
    fireEvent.click(screen.getByRole('checkbox', { name: texts.withoutGrade }))
    expect(screen.queryByText(b)).toBeNull()
    type(a, '5') // The row stays while its grade is typed
    fireEvent.change(screen.getByLabelText(messages.lectures.new.search), { target: { value: 'nobody' } })
    expect(screen.queryByText(a)).toBeNull()
    fireEvent.change(screen.getByLabelText(messages.lectures.new.search), { target: { value: '' } })
    expect(field(a).value).toBe('5')
    await save()
    expect(await stored(ids[0])).toBe('5')
    expect(screen.queryByText(a)).toBeNull()
  })

  it('filters by class (4.6)', async () => {
    const { s, names: [a] } = await school(1)
    const key = `${s.tag}${A}`
    const c = await klass(s.yearId, 1, [key], { [key]: s.c.o[A] })
    const { id } = await gradeStudent({ c: { ...c, o: { [A]: s.c.o[A] } } })
    const { fullName: b } = await db.user.findUniqueOrThrow({ where: { id } })
    await open(s)
    const filter = screen.getByLabelText(messages.lectures.new.classLabel)
    const shown = () => [a, b].map((name) => screen.queryByRole('textbox', { name: `${texts.activities}: ${name}` }) !== null)
    expect(shown()).toEqual([true, true])
    fireEvent.change(filter, { target: { value: c.name } })
    expect(shown()).toEqual([false, true])
    fireEvent.change(filter, { target: { value: s.c.name } })
    expect(shown()).toEqual([true, false])
  })

  it('marks every wrong field and sends nothing (4.4)', async () => {
    const { s, names: [a, b], ids } = await school(2)
    await open(s)
    type(a, '21')
    type(b, '3.333')
    fireEvent.change(screen.getByLabelText(messages.lectures.new.search), { target: { value: a } })
    await save()
    for (const name of [a, b]) expect(field(name).getAttribute('aria-invalid')).toBe('true')
    expect(has(fillText(texts.valueInvalid, { max: '20' }))).toBe(true)
    expect(browser.sent).toEqual([])
    type(a, '20')
    type(b, 'x')
    await save()
    expect([browser.sent, await stored(ids[0])]).toEqual([[], null])
  })

  it('keeps the values after no answer and after a conflict (4.7, 4.9)', async () => {
    const { s, names: [a], ids } = await school(1)
    await open(s)
    type(a, '15')
    browser.state.offline = true
    await save()
    expect(has(messages.bulk.noAnswer)).toBe(true)
    expect(field(a).value).toBe('15')
    // Another person saves in the meantime
    await saved(saveActivities(asTeacher(s.teacher), { offeringId: s.c.o[A], percentage: '20', grades: [{ id: ids[0], value: '9', seen: [null] }] }))
    await save()
    expect(has(texts.conflict)).toBe(true)
    expect(has(fillText(texts.savedNow, { grade: '9' }))).toBe(true)
    expect([field(a).value, await stored(ids[0])]).toEqual(['15', '9'])
    await save()
    expect(await stored(ids[0])).toBe('15')
  })

  it('still saves after many answers were lost', async () => {
    const { s, names: [a], ids } = await school(1)
    await open(s)
    for (const value of ['1', '2', '3', '4', '5']) {
      type(a, value)
      browser.state.offline = true
      await save()
    }
    await save()
    expect([await stored(ids[0]), has(texts.saved)]).toEqual(['5', true])
  })

  it('saves the others when a grade was released, and keeps the typed value on the page (4.11)', async () => {
    const { s, names: [a, b], ids } = await school(2)
    await fill(s, s.students[0], A, 20, 20, '20')
    await open(s)
    type(a, '7')
    type(b, '8')
    await release(s, ids[0])
    await save()
    expect([await stored(ids[0]), await stored(ids[1])]).toEqual(['20', '8'])
    expect(has(texts.alreadyReleased)).toBe(true)
    expect(has(`${a}: ${fillText(texts.notSaved, { grade: '7' })}`)).toBe(true)
    expect(screen.queryByRole('textbox', { name: `${texts.activities}: ${a}` })).toBeNull()
    expect(has(fillText(texts.outOf, { grade: '20', max: '20' }))).toBe(true)
  })

  it('a student who left takes nothing of the others away', async () => {
    const { s, names: [a, b], ids } = await school(2)
    await open(s)
    type(a, '7')
    type(b, '8')
    await saved(endMembership(at(s.admin, '2026-12-01'), { membershipId: s.students[0].membershipId, kind: 'LEFT', reason: 'x', endedOn: '2026-12-01' }))
    await save()
    expect(has(messages.academics.staleData)).toBe(true)
    expect(has(`${a}: ${fillText(texts.notSaved, { grade: '7' })}`)).toBe(true)
    expect(field(b).value).toBe('8')
    await save()
    expect([await stored(ids[0]), await stored(ids[1])]).toEqual([null, '8'])
  })

  it('a changed percentage saves nothing, and shows the typed values beside the new maximum (4.10)', async () => {
    const { s, names: [a, b], ids } = await school(2)
    await enter(s, ids[1], ACTIVITIES, '10')
    await open(s)
    type(a, '17')
    await db.offering.update({ where: { id: s.c.o[A] }, data: { activitiesPercentage: 10 } })
    await save()
    expect(has(fillText(texts.maxChanged, { max: '10' }))).toBe(true)
    expect([await stored(ids[0]), field(a).value, field(b).value]).toEqual([null, '', '5'])
    expect(has(`${a}: ${fillText(texts.notSaved, { grade: '17' })}`)).toBe(true)
    type(a, '8.5')
    await save()
    expect([await stored(ids[0]), has(texts.saved)]).toEqual(['8.5', true])
  })

  it('has no field while the activities do not count (4.12)', async () => {
    const { s } = await school(1)
    await db.offering.update({ where: { id: s.c.o[A] }, data: { activitiesPercentage: 0 } })
    await open(s)
    expect(has(texts.noActivities)).toBe(true)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: texts.save })).toBeNull()
  })
})
