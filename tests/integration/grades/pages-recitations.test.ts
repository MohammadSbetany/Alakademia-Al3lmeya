// @vitest-environment jsdom
import { clearCookies, redirectOf } from '../setup/next-mocks'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminRecitationsPage from '@/app/admin/recitations/page'
import { POST } from '@/app/api/classes/[id]/semester-recitations/route'
import TeacherRecitationsPage from '@/app/teacher/offerings/[id]/recitations/page'
import { RequiredHizbForm } from '@/components/grades/RequiredHizbForm'
import { SemesterRecitationForm } from '@/components/grades/SemesterRecitationForm'
import { SemesterRecitationHistory } from '@/components/grades/SemesterRecitationHistory'
import { db } from '@/lib/db'
import { adminRecitations, teacherRecitations } from '@/lib/db/queries/grade-pages'
import { recordRecitations, setRequiredHizb } from '@/lib/grades/recitations'
import { fillText, messages, requiredHizb } from '@/lib/i18n'
import { saved, unchanged } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { browserFetch } from './staff-pages'
import { asAdmin, asTeacher, gradeSchool, NOW, type School } from './world'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh }),
  usePathname: () => '/admin/recitations',
}))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const texts = messages.semesterRecitation
const academics = messages.academics.pages
const A = 'a@1'
const TODAY = '2027-06-20'
const UNKNOWN = '00000000-0000-4000-8000-000000000000'

let browser: ReturnType<typeof browserFetch>
let rerendering: Promise<void> | undefined
beforeEach(() => {
  clearCookies()
  refresh.mockReset()
  browser = browserFetch(POST)
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function school(students: number, hizb = [1, 2]) {
  const s = await gradeSchool(students)
  // Study year 1 and semester 1, the same for every school of this file
  const seen = (await db.requiredHizb.findFirst({ where: { studyYear: 1, semester: 'FIRST' } }))?.numbers ?? []
  await saved(setRequiredHizb(asAdmin(s.admin), { studyYear: 1, semester: 'FIRST', seen, numbers: hizb }))
  const names: string[] = []
  for (const [i, { id }] of s.students.entries()) names.push((await db.user.update({ where: { id }, data: { fullName: `طالب ${i} ${s.tag}` } })).fullName)
  return { s, names }
}
const stored = async (s: School) => {
  const rows = await db.semesterRecitation.findMany({ where: { classId: s.c.id, cancelledAt: null } })
  return s.students.map(({ id }) => rows.find((r) => r.studentId === id)?.result ?? null)
}
const mount = async (element: () => Promise<ReturnType<typeof createElement>>) => {
  const view = render(await element())
  refresh.mockImplementation(() => {
    rerendering = element().then((next) => view.rerender(next))
  })
}
/** The form of the teacher, as the page gives it */
async function openTeacher(s: School) {
  await logIn(s.teacher)
  await mount(async () => {
    const { groups: [group] } = (await teacherRecitations(db, s.teacher, s.c.o[A], new Date()))!
    return createElement(SemesterRecitationForm, {
      classId: group.classId, semester: 'FIRST', today: TODAY, hizb: group.hizb, students: group.students,
    })
  })
}
async function openAdmin(s: School) {
  await logIn(s.admin)
  await mount(async () => {
    const found = (await adminRecitations(db, s.c.id, 'FIRST', new Date()))!
    return createElement(SemesterRecitationForm, {
      classId: s.c.id, semester: 'FIRST', today: TODAY, hizb: found.hizb, students: found.students,
      below: Object.fromEntries(found.students.map((x) => [x.id, createElement(SemesterRecitationHistory, { name: x.name, entries: x.entries, today: TODAY })])),
    })
  })
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/** A click that sends something, and the wait for the answer and the refresh */
const send = (name: string, within_: ReturnType<typeof within> | typeof screen = screen) => act(async () => {
  fireEvent.click(within_.getByRole('button', { name }))
  await browser.idle()
  await rerendering
})
const choice = (result: 'PASSED' | 'NOT_PASSED', name: string) => `${texts[result]}: ${name}`
const has = (text: string) => document.body.textContent!.includes(text)

describe('recording several students (11.7)', () => {
  it('saves them with one button and one date, and shows them as text', async () => {
    const { s, names: [a, b, c] } = await school(3)
    await openTeacher(s)
    expect(has(`${requiredHizb([1, 2])}: 1${messages.ui.listSeparator}2`)).toBe(true)
    fireEvent.change(screen.getByLabelText(academics.recitationDate), { target: { value: '2027-01-05' } })
    click(choice('PASSED', a))
    click(choice('NOT_PASSED', b))
    click(choice('PASSED', c))
    click(choice('PASSED', c)) // A second tap takes it back
    expect(has(fillText(texts.chosen, { count: 2 }))).toBe(true)
    await send(texts.save)
    expect(await stored(s)).toEqual(['PASSED', 'NOT_PASSED', null])
    expect(browser.sent.map((x) => [x.body.recitedOn, (x.body.results as unknown[]).length])).toEqual([['2027-01-05', 2]])
    expect(has(texts.saved)).toBe(true)
    for (const name of [a, b]) expect(screen.queryByRole('button', { name: choice('PASSED', name) })).toBeNull()
    expect(screen.getByRole('button', { name: choice('PASSED', c) })).toBeTruthy()
  })

  it('keeps the choices without an answer, and names those that another person recorded first (11.8)', async () => {
    const { s, names: [a, b] } = await school(2)
    await openTeacher(s)
    click(choice('PASSED', a))
    click(choice('PASSED', b))
    browser.state.offline = true
    await send(texts.save)
    expect(has(messages.bulk.noAnswer)).toBe(true)
    expect(screen.getByRole('button', { name: choice('PASSED', a) }).getAttribute('aria-pressed')).toBe('true')
    await saved(recordRecitations(asAdmin(s.admin), {
      classId: s.c.id, semester: 'FIRST', recitedOn: TODAY, hizb: [1, 2], results: [{ studentId: s.students[0].id, result: 'NOT_PASSED' }],
    }))
    await send(texts.save)
    expect(await stored(s)).toEqual(['NOT_PASSED', 'PASSED'])
    expect(has(texts.exists)).toBe(true)
    expect(has(`${a}: ${fillText(messages.grades.notSaved, { grade: texts.PASSED })}`)).toBe(true)
  })

  it('saves nothing when the required hizb changed, says so, and keeps the choices', async () => {
    const { s, names: [a] } = await school(1)
    await openTeacher(s)
    click(choice('PASSED', a))
    await saved(setRequiredHizb(asAdmin(s.admin), { studyYear: 1, semester: 'FIRST', seen: [1, 2], numbers: [3] }))
    await send(texts.save)
    expect([await stored(s), has(texts.hizbChanged)]).toEqual([[null], true])
    expect(screen.getByRole('button', { name: choice('PASSED', a) }).getAttribute('aria-pressed')).toBe('true')
    await send(texts.save)
    expect(await stored(s)).toEqual(['PASSED'])
  })
})

describe('admin changes a result (11.9)', () => {
  it('asks first, shows the old values, and lets a cancelled one be recorded again', async () => {
    const { s, names: [a] } = await school(1)
    await openAdmin(s)
    click(choice('PASSED', a))
    await send(texts.save)

    // The name of the button ends with the entry
    const start = (action: string) => `${fillText(academics.actionsFor, { action, name: a })} (`
    const change = (action: string) => fireEvent.click(screen.getByRole('button', { name: (name) => name.startsWith(start(action)) }))
    const dialog = () => within(screen.getByRole('dialog'))
    change(academics.editEntry)
    fireEvent.click(dialog().getByRole('radio', { name: messages.academics.recitation.NOT_PASSED }))
    expect(await stored(s)).toEqual(['PASSED'])
    await send(messages.ui.save, dialog())
    await act(async () => void (await vi.waitFor(async () => expect(await stored(s)).toEqual(['NOT_PASSED']))))
    cleanup()
    await openAdmin(s)
    expect(has(texts.history)).toBe(true)
    expect(has(fillText(academics.entryWas, { result: texts.PASSED }).split('{')[0].trim())).toBe(true)

    change(academics.cancelEntry)
    expect(has(texts.confirmCancel)).toBe(true)
    await send(academics.cancelEntry, dialog())
    await act(async () => void (await vi.waitFor(async () => expect(await stored(s)).toEqual([null]))))
    cleanup()
    await openAdmin(s)
    expect(has(academics.entryCancelled)).toBe(true)
    click(choice('PASSED', a))
    await send(texts.save)
    expect(await stored(s)).toEqual(['PASSED'])
  })

  it('sets the required hizb with numbers typed on a phone (11.1)', async () => {
    const { s } = await school(0)
    await logIn(s.admin)
    render(createElement(RequiredHizbForm, { studyYear: 2, semester: 'SECOND', numbers: [] }))
    const input = screen.getByRole('textbox')
    const button = messages.ui.save
    const submit = () => act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${button}`) }))
    })
    fireEvent.change(input, { target: { value: '61' } })
    await submit()
    expect(has(texts.hizbInvalid)).toBe(true)
    fireEvent.change(input, { target: { value: '٥٩.٦٠، 58' } })
    await submit()
    await vi.waitFor(() => expect(has(texts.requiredSaved)).toBe(true), { timeout: 10_000 })
    expect((await db.requiredHizb.findFirst({ where: { studyYear: 2, semester: 'SECOND' } }))!.numbers).toEqual([58, 59, 60])
  })
})

describe('the field of the required hizb', () => {
  it('shows the numbers that another admin saved, and keeps the message after the own save', async () => {
    const { s } = await school(0)
    await logIn(s.admin)
    const form = (numbers: number[]) => createElement(RequiredHizbForm, { studyYear: 3, semester: 'FIRST', numbers })
    const view = render(form([1]))
    const input = screen.getByRole<HTMLInputElement>('textbox')
    // Another admin saves, and a refresh of the page brings the numbers
    await saved(setRequiredHizb(asAdmin(s.admin), { studyYear: 3, semester: 'FIRST', seen: [], numbers: [7, 8] }))
    view.rerender(form([7, 8]))
    expect(input.value).toBe(['7', '8'].join(messages.ui.listSeparator))

    fireEvent.change(input, { target: { value: '9 10' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })
    await vi.waitFor(() => expect(has(texts.requiredSaved)).toBe(true), { timeout: 10_000 })
    view.rerender(form([9, 10]))
    expect(has(texts.requiredSaved)).toBe(true)
    expect(screen.getByRole('textbox')).toBe(input)
    expect(input.value).toBe(['9', '10'].join(messages.ui.listSeparator))
  })
})

describe('the pages', () => {
  const teacher = (id: string, query: Record<string, string> = {}) => async () =>
    renderToStaticMarkup(await TeacherRecitationsPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) }))
  const admin = (query: Record<string, string> = {}) => async () =>
    renderToStaticMarkup(await AdminRecitationsPage({ searchParams: Promise.resolve(query) }))

  it('show the class to the teacher of the offering and to admin', async () => {
    const { s, names: [a] } = await school(1)
    await logIn(s.teacher)
    const page = await unchanged(teacher(s.c.o[A], { class: 'x' }))
    expect(page).toContain(a)
    expect(page).toContain(s.c.name)
    await logIn(s.admin)
    const all = await unchanged(admin({ year: s.yearId, semester: 'FIRST', class: s.c.id }))
    expect(all).toContain(a)
    expect(all).toContain(texts.requiredTitle)
    expect(findSecrets(page + all)).toEqual([])
    for (const query of [{ class: UNKNOWN }, { class: 'x' }] as Record<string, string>[]) expect(await admin(query)()).not.toContain(a)
  })

  it('refuse everybody else, and answer a wrong ID the same way (14.3)', async () => {
    const { s } = await school(1)
    const { s: other } = await school(1)
    await logIn(s.teacher)
    for (const id of [other.c.o[A], UNKNOWN, 'x']) expect(await redirectOf(teacher(id))).toBe('/403')
    expect(await redirectOf(admin({ class: s.c.id }))).toBe('/403')
    await logInAs('STUDENT')
    for (const page of [teacher(s.c.o[A]), admin()]) expect(await redirectOf(page)).toBe('/403')
    await logIn(s.admin)
    expect(await redirectOf(teacher(s.c.o[A]))).toBe('/403')
    clearCookies()
    expect(await redirectOf(admin())).toBe('/login')
    await expect(saved(recordRecitations(asTeacher(other.teacher), {
      classId: s.c.id, semester: 'FIRST', recitedOn: TODAY, hizb: [1, 2], results: [{ studentId: s.students[0].id, result: 'PASSED' }],
    }))).rejects.toThrow()
  })
})
