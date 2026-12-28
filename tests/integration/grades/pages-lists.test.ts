// @vitest-environment jsdom
import { clearCookies } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { decideResultAction, tryAgainAction } from '@/app/actions/grades'
import ClassResultsPage from '@/app/admin/classes/[id]/results/page'
import WaitingPage from '@/app/admin/waiting/page'
import DecisionsPage from '@/app/admin/grades/decisions/page'
import ResultsListPage from '@/app/admin/grades/results/page'
import { ResultsForm } from '@/components/academics/ResultsForm'
import { WaitingList } from '@/components/academics/WaitingList'
import { Decisions } from '@/components/grades/Decisions'
import { ResultSubjects } from '@/components/grades/ResultSubjects'
import { StoppedReason } from '@/components/grades/StoppedReason'
import { WaitingResults } from '@/components/grades/WaitingResults'
import { getResultsPage, getWaitingPage, hebronDay, type WaitingStudent } from '@/lib/academics'
import { db } from '@/lib/db'
import { decisionsPage, resultGrades, waitingResultsPage } from '@/lib/db/queries/grade-pages'
import { stoppedMoves, type Stopped } from '@/lib/grades/automatic'
import { fillText, messages, warningText } from '@/lib/i18n'
import { itIsAnAdminAction } from '../academics/action-checks'
import { klass, membershipsOf } from '../academics/world'
import { itIsOnlyForAdmins, logIn } from '../setup/log-in'
import { findSecrets } from '../setup/no-secrets'
import { comeFrom, newPerson } from '../setup/people'
import { enter, fill, gradeSchool, past, release, sit, transfer, type School } from './world'

// The two lists of decisions, with their real Server Actions

vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => {}, refresh: () => {} }) }))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
beforeEach(() => {
  clearCookies()
  comeFrom(newPerson().ipAddress)
})
afterEach(cleanup)

const KEY = 'a@1'
const texts = messages.grades
const wait = { timeout: 15_000 }
const NOBODY = '00000000-0000-4000-8000-000000000000'
const resultsPage = () => ResultsListPage({ searchParams: Promise.resolve({}) })
const decisions = () => DecisionsPage({ searchParams: Promise.resolve({}) })
const html = async (page: () => Promise<React.ReactNode>) => renderToStaticMarkup(await page())
const nameOf = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id } })).fullName

/** A final grade with an admin grade 31 of 40 for the midterm, whose result 10 of 20 therefore waits */
async function waiting(count: number): Promise<School> {
  const s = await gradeSchool(count)
  await past(s)
  for (const student of s.students) {
    await fill(s, student, KEY, 10, 20, '15')
    await enter(s, student.e[KEY], s.exams[KEY].midterm, '31')
    await release(s, student.e[KEY], new Date())
  }
  return s
}
const rowsOf = async () => (await waitingResultsPage(db, 1, new Date())).rows

describe('the results that wait', () => {
  itIsOnlyForAdmins(resultsPage)

  it('shows the grade in use and the new one, and both buttons decide (7.5, 7.6)', async () => {
    const s = await waiting(2)
    const names = [await nameOf(s.students[0].id), await nameOf(s.students[1].id)]
    await logIn(s.admin)
    const page = await html(resultsPage)
    for (const text of [...names, s.c.name, texts.inUse, texts.newGrade, '31 من 40', '20 من 40', texts.useResult, texts.keepGrade]) expect(page).toContain(text)
    expect(findSecrets(page)).toEqual([])

    const data = await waitingResultsPage(db, 1, new Date())
    render(createElement(WaitingResults, data))
    const card = (name: string) => within(screen.getByRole('heading', { name }).closest('li')!)

    fireEvent.click(card(names[0]).getByRole('button', { name: new RegExp(texts.keepGrade) }))
    await screen.findByText(texts.decisionSaved, {}, wait)
    expect((await rowsOf()).map((r) => r.name)).toEqual([names[1]])

    fireEvent.click(card(names[1]).getByRole('button', { name: new RegExp(texts.useResult) }))
    const dialog = await screen.findByRole('dialog', {}, wait)
    expect(dialog.textContent).toContain(fillText(messages.warning.W49, { count: 1 }))
    fireEvent.click(within(dialog).getByRole('button', { name: messages.warning.continue }))
    await screen.findByText(texts.decisionSaved, {}, wait)
    expect(await rowsOf()).toEqual([])
    expect((await db.enteredGrade.findMany({ where: { enrollmentId: s.students[1].e[KEY], examId: s.exams[KEY].midterm }, orderBy: { number: 'asc' } }))
      .map((g) => g.value?.toString() ?? null)).toEqual(['31', null])
    cleanup()
    expect(await html(resultsPage)).toContain(messages.academics.new.nothingFound)
  })

  it('names the old class of a result that waits there after a transfer (7.5, 8.1)', async () => {
    const s = await gradeSchool(1)
    await past(s)
    const [student] = s.students
    await sit(student.id, s.exams[KEY].midterm, 10)
    await enter(s, student.e[KEY], s.exams[KEY].midterm, '31')
    const to = await gradeSchool(0, [KEY], s)
    await past(to)
    await transfer(s, student, to, '2027-01-12')
    const rows = (await rowsOf()).filter((r) => r.enrollmentId === student.e[KEY])
    expect(rows.map((r) => [r.className, r.oldClass])).toEqual([[s.c.name, true]])
    render(createElement(WaitingResults, { rows, page: 1, pages: 1 }))
    expect(screen.getByText(texts.oldClassResult)).toBeTruthy()
    expect(screen.getByText(s.c.name)).toBeTruthy()
  })

  it('has pages of 20 (13.7)', async () => {
    const s = await waiting(21)
    expect((await rowsOf()).length).toBe(20)
    // Also the one of the old class of the test before
    const data = await waitingResultsPage(db, 9, new Date())
    expect([data.page, data.pages, data.rows.length]).toEqual([2, 2, 2])
  })
})

describe('decideResultAction', () => {
  itIsAnAdminAction(decideResultAction, () => ({ enrollmentId: NOBODY, examId: NOBODY, use: true, result: 'x', confirmed: [] }), [
    { enrollmentId: 'x' }, { examId: 'x' }, { use: 'true' }, { result: 'x'.repeat(201) }, { result: undefined }, { confirmed: undefined }, { more: 1 },
  ])
})

describe('the students who wait for a decision', () => {
  itIsOnlyForAdmins(decisions)

  it('says when the list is empty (13.7)', () => {
    expect(renderToStaticMarkup(createElement(Decisions, { rows: [], page: 1, pages: 1 }))).toContain('لا توجد نتائج')
  })

  it('shows the class, the failed subjects with their grades and the way to the result (10.6)', async () => {
    const s = await gradeSchool(1, ['a@1', 'b@2'])
    await past(s)
    const [student] = s.students
    await fill(s, student, 'a@1', 0, 0, '0')
    await fill(s, student, 'b@2', 20, 20, '20')
    for (const id of Object.values(student.e)) await release(s, id, new Date())
    await logIn(s.admin)
    const page = await html(decisions)
    for (const text of [await nameOf(student.id), s.c.name, texts.failedSubjects, `${s.tag}a`, `/admin/classes/${s.c.id}/results`, texts.recordResult]) {
      expect(page).toContain(text)
    }
    expect(page).not.toContain(texts.tryAgain)
    expect(findSecrets(page)).toEqual([])
  })

  it('tries again when the automatic result is missing, and says why the student still waits (10.12)', async () => {
    const s = await gradeSchool(1, ['b@2'])
    await past(s)
    const [student] = s.students
    await fill(s, student, 'b@2', 20, 20, '20')
    await release(s, student.e['b@2'], new Date())
    await logIn(s.admin)
    const name = await nameOf(student.id)
    const mine = async () => {
      const data = await decisionsPage(db, 1, new Date())
      return { ...data, rows: data.rows.filter((r) => r.studentId === student.id) }
    }
    render(createElement(Decisions, await mine()))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(texts.tryAgain) }))
    await screen.findByText(fillText(texts.stillWaits, { name }), {}, wait)
    expect(screen.getByText(messages.academics.waiting.nextClass)).toBeTruthy()
    expect(await membershipsOf(student.id)).toEqual([`${s.c.name} MAIN 2026-09-01 PASSED`])
    cleanup()

    // With a next class, the try of another student moves them
    const t = await gradeSchool(1, ['b@2'])
    await past(t)
    const next = await klass((await gradeSchool(0, [], { start: 2027 })).yearId, 2, [`${t.tag}n@1`])
    await db.class.update({ where: { id: t.c.id }, data: { nextClassId: next.id } })
    const [moved] = t.students
    await fill(t, moved, 'b@2', 20, 20, '20')
    await release(t, moved.e['b@2'], new Date())
    const data = await decisionsPage(db, 1, new Date())
    render(createElement(Decisions, { ...data, rows: data.rows.filter((r) => r.studentId === moved.id) }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(texts.tryAgain) }))
    await screen.findByText(fillText(texts.triedAgain, { name: await nameOf(moved.id) }), {}, wait)
    await waitFor(async () => expect((await membershipsOf(moved.id)).length).toBe(2), wait)
  })
})

describe('the results page of a class', () => {
  it('shows the grades beside each student, and W53 and W54 in the dialog (10.10)', async () => {
    const s = await gradeSchool(1, ['a@1', 'b@2'])
    await past(s)
    const [student] = s.students
    await fill(s, student, 'a@1', 20, 20, '20')
    await release(s, student.e['a@1'], new Date())
    await logIn(s.admin)
    const page = await html(() => ClassResultsPage({ params: Promise.resolve({ id: s.c.id }), searchParams: Promise.resolve({}) }))
    for (const text of [`${s.tag}a`, `${s.tag}b`, texts.passed, texts.released, texts.noGrade]) expect(page).toContain(text)
    expect(findSecrets(page)).toEqual([])

    const data = (await getResultsPage(s.c.id, {}))!
    const grades = await resultGrades(db, data.rows, new Date())
    const below = Object.fromEntries(data.rows.map((r) => [r.membershipId, createElement(ResultSubjects, { of: grades[r.membershipId] })]))
    render(createElement(ResultsForm, { classId: s.c.id, rows: data.rows, page: 1, pages: 1, below }))
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('radio', { name: messages.academics.result.STAYED }))
    fireEvent.click(screen.getByRole('button', { name: messages.academics.new.recordResult }))
    const dialog = await screen.findByRole('dialog', {}, wait)
    expect(dialog.textContent).toContain(fillText(messages.warning.W53, { subjects: `${s.tag}b` }))
    expect(dialog.textContent).toContain(messages.warning.W54)
    fireEvent.click(within(dialog).getByRole('button', { name: messages.warning.continue }))
    await screen.findByText(messages.academics.new.saved, {}, wait)
    expect(await membershipsOf(student.id)).toEqual([`${s.c.name} MAIN 2026-09-01 STAYED`])
  })
})

describe('the waiting list', () => {
  const waitingPage = () => WaitingPage({ searchParams: Promise.resolve({}) })

  it('gives each reason of a stopped move its text (10.3)', () => {
    const text = (stopped: Stopped) => renderToStaticMarkup(createElement(StoppedReason, { stopped }))
    expect(text({ reason: 'NO_CLASS' })).toContain(messages.academics.waiting.nextClass)
    expect(text({ reason: 'OWN_PLACEMENT' })).toContain(texts.tookSubjects)
    expect(text({ reason: 'MISTAKE' })).toContain(texts.placedByMistake)
    expect(text({ reason: 'BY_HAND' })).toContain(texts.movedByHand)
    expect(text({ reason: 'ERROR' })).toContain(texts.automaticFailed)
    expect(text({ reason: 'ERROR', error: 'auth.busy' })).toContain(messages.auth.busy)
    expect(text({ reason: 'WARNINGS', warnings: [{ student: { id: 'x', name: 'x' }, fingerprint: 'x', warnings: [{ code: 'W54', params: {} }] }] })).toContain(messages.warning.W54)
  })

  it('names each reason once, also when a warning says the same (AS 15.2)', () => {
    const warning = (code: 'W9' | 'W11') => ({ code, params: {} })
    const student: WaitingStudent = {
      membershipId: 'm', studentId: 's', name: 'طالب', active: true, idLast4: undefined, result: 'PASSED', leftOut: [], reasons: ['recitation'],
      oldClass: { id: 'c', name: 'صف', studyYear: 2, year: { id: 'y', name: '2026-2027' } },
    }
    const text = (reasons: WaitingStudent['reasons'], codes: ('W9' | 'W11')[]) => renderToStaticMarkup(createElement(WaitingList, {
      students: [{ ...student, reasons }], classes: [], withInactive: false, page: 1, pages: 1,
      stopped: { s: { reason: 'WARNINGS', warnings: [{ student: { id: 's', name: 'طالب' }, fingerprint: 'x', warnings: codes.map(warning) }] } },
    }))
    const { recitation } = messages.academics.waiting
    const { W9, W11 } = messages.warning
    const once = text(['recitation'], ['W11'])
    expect(once).toContain(recitation)
    expect(once).not.toContain(W11)
    expect(once).toContain(texts.tryAgain)
    // Another warning stays
    const other = text(['recitation'], ['W9', 'W11'])
    expect(other).toContain(W9)
    expect(other).not.toContain(W11)
    expect(text(['chooseClass'], ['W11'])).toContain(W11)
  })

  it('shows the warnings that stopped a move, and "try again" moves the student once they are gone (10.3, 10.4)', async () => {
    const s = await gradeSchool(1, ['b@2'], { studyYear: 2 })
    await past(s)
    const next = await klass((await gradeSchool(0, [], { start: 2027 })).yearId, 3, [`${s.tag}n@1`])
    await db.class.update({ where: { id: s.c.id }, data: { nextClassId: next.id } })
    const [student] = s.students
    await fill(s, student, 'b@2', 20, 20, '20')
    await release(s, student.e['b@2'], new Date())
    await logIn(s.admin)
    expect(await tryAgainAction({ studentId: student.id, confirmed: [] })).toMatchObject({ success: true, data: { reason: 'WARNINGS' } })

    const stopped = (await stoppedMoves(db, [student.id], hebronDay(new Date()))).get(student.id)!
    expect(stopped.reason).toBe('WARNINGS')
    const warnings = stopped.reason === 'WARNINGS' ? stopped.warnings.flatMap((group) => group.warnings) : []
    const page = (await html(waitingPage)).replace(/<[^>]*>/g, '')
    for (const text of [messages.academics.waiting.recitation, texts.tryAgain]) expect(page).toContain(text)
    // The missing recitation is one of the reasons already (AS 15.2). The others have no reason there
    for (const warning of warnings) expect(page.includes(warningText(warning)), warning.code).toBe(warning.code !== 'W11')

    await db.year3Recitation.create({ data: { id: randomUUID(), studentId: student.id, result: 'PASSED', recitedOn: new Date('2026-12-01'), recordedById: s.admin, createdAt: new Date() } })
    const data = await getWaitingPage({})
    const students = data.students.filter((x) => x.studentId === student.id)
    render(createElement(WaitingList, { ...data, students, stopped: { [student.id]: stopped } }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(texts.tryAgain) }))
    await screen.findByText(fillText(texts.triedAgain, { name: students[0].name }), {}, wait)
    expect(await membershipsOf(student.id)).toHaveLength(2)
  })
})
