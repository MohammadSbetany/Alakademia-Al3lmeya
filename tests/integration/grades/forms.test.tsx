// @vitest-environment jsdom
import { clearCookies } from '../setup/next-mocks'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExamActions } from '@/components/exams/ExamActions'
import { EndRelease } from '@/components/grades/EndRelease'
import { PartActions } from '@/components/grades/PartActions'
import { PassMarkForm } from '@/components/grades/PassMarkForm'
import { PercentagesForm } from '@/components/grades/PercentagesForm'
import { ReleaseList } from '@/components/grades/ReleaseList'
import { db } from '@/lib/db'
import { enrollmentPage, percentagesPage, releasePage } from '@/lib/db/queries/grade-pages'
import { ACTIVITIES } from '@/lib/grades'
import { fillText, messages } from '@/lib/i18n'
import { logIn } from '../setup/log-in'
import { comeFrom, newPerson } from '../setup/people'
import { enter, fill, gradeSchool, gradeStudent, past, release, sit, type School } from './world'

// The forms with their real Server Actions: each one sends exactly the fields that the strict schema takes

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', async (original) => ({ ...(await original<object>()), useRouter: () => ({ push }) }))
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
beforeEach(() => {
  clearCookies()
  comeFrom(newPerson().ipAddress)
  push.mockClear()
})
afterEach(cleanup)

const KEY = 'a@1'
const texts = messages.grades
const wait = { timeout: 15_000 }
const button = (name: string) => screen.getByRole('button', { name })
// A text of the warning can be on the page a moment before its dialog opens, while the empty first dialog is still open
const goOn = async () => fireEvent.click(
  await waitFor(() => within(screen.getByRole('dialog')).getByRole('button', { name: messages.warning.continue }), wait)
)

/** One final grade: midterm 20 of 40, final 40 of 40, activities 15 of 20. */
async function finalGrade(): Promise<School> {
  const s = await gradeSchool(1)
  await past(s)
  await fill(s, s.students[0], KEY, 10, 20, '15')
  await release(s, s.students[0].e[KEY], new Date())
  await logIn(s.admin)
  return s
}
const nameOf = async (s: School) => (await db.user.findUniqueOrThrow({ where: { id: s.students[0].id } })).fullName
/** The rows of GradeChanges: the name, and the old and the new grade */
const changesShown = async () => (await waitFor(() => within(screen.getByRole('dialog')).getAllByRole('listitem'), wait))
  .flatMap((row) => { const values = [...row.querySelectorAll('bdi')].map((x) => x.textContent); return values.length === 2 ? [[row.querySelector('p')!.textContent, ...values]] : [] })

describe('the form of the percentages', () => {
  it('shows the total while typing, the grades that change, and then saves (2.2, 2.4, 1.3)', async () => {
    const s = await finalGrade()
    const { parts } = (await percentagesPage(db, s.c.o[KEY], new Date()))!
    render(<PercentagesForm offeringId={s.c.o[KEY]} parts={parts} />)
    const [midterm, final] = screen.getAllByRole<HTMLInputElement>('textbox')
    const total = () => screen.getAllByRole('status').map((x) => x.textContent!.replaceAll('\u200e', ''))
    expect(total()).toContain(fillText(texts.total, { total: 100 }))
    fireEvent.change(midterm, { target: { value: '٦٠' } })
    expect(total()).toContain(fillText(texts.totalNot100, { total: 120 }))
    fireEvent.change(final, { target: { value: '19,5' } })
    expect(total()).toContain(fillText(texts.totalNot100, { total: '99.5' }))

    fireEvent.change(final, { target: { value: '' } })
    fireEvent.click(button(messages.ui.save))
    expect((await screen.findByRole('alert')).textContent).toBe(texts.percentageInvalid)
    expect(document.activeElement).toBe(final)

    fireEvent.change(final, { target: { value: '20' } })
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(fillText(messages.warning.W49, { count: 1 }), {}, wait)
    expect(await changesShown()).toEqual([[await nameOf(s), '75', '65']])
    await goOn()
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/admin/offerings/${s.c.o[KEY]}`), wait)
    expect((await percentagesPage(db, s.c.o[KEY], new Date()))!.parts.map((p) => p.percentage)).toEqual(['60', '20', '20'])
  })
})

describe('the dialog of the exams', () => {
  it('shows the old and new grade too (1.3, 2.10)', async () => {
    const s = await finalGrade()
    render(
      <ExamActions
        examId={s.exams[KEY].midterm} started allowed={{ publish: false, unpublish: false, cancel: true, restore: false }}
        summary={{ name: '', classes: '', start: '', end: '', duration: 60, questions: 2, points: '20', intro: 0, startsAt: null, now: '' }}
      />
    )
    fireEvent.click(button(messages.exams.action.cancel))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.exams.action.cancel }))
    await screen.findByText(fillText(messages.warning.W49, { count: 1 }), {}, wait)
    expect(await changesShown()).toEqual([[await nameOf(s), '75', '55 من 60']])
  })
})

describe('the forms on the page of one student', () => {
  const showPart = async (s: School, key: string) => {
    cleanup()
    const page = (await enrollmentPage(db, s.students[0].e[KEY], new Date()))!
    const part = page.parts.find((p) => p.key === key)!
    render(<PartActions enrollmentId={page.id} part={part}>now</PartActions>)
    return part
  }
  const named = (action: string, part: string) => button(fillText(texts.actionFor, { action, part }))
  const inDialog = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name })
  const noDialog = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), wait)

  it('enter an admin grade and remove it again, each after the old and new grade (3.5, 3.6, 7.1)', async () => {
    const s = await finalGrade()
    const { midterm } = s.exams[KEY]
    const { name } = await showPart(s, midterm)
    expect(screen.queryByRole('button', { name: fillText(texts.actionFor, { action: texts.removeAdminGrade, part: name }) })).toBeNull()
    fireEvent.click(named(texts.enterAdminGrade, name))
    const field = screen.getByRole<HTMLInputElement>('textbox')
    // Empty would mean "remove", so the form never sends it
    for (const wrong of ['', '41', 'x']) {
      fireEvent.change(field, { target: { value: wrong } })
      fireEvent.click(inDialog(messages.ui.save))
      expect((await screen.findByRole('alert')).textContent).toBe(fillText(texts.valueInvalid, { max: 40 }))
    }
    fireEvent.change(field, { target: { value: '٣٧,٢٥' } })
    fireEvent.click(inDialog(messages.ui.save))
    await screen.findByText(fillText(messages.warning.W49, { count: 1 }), {}, wait)
    expect(await changesShown()).toEqual([[await nameOf(s), '75', '92.3']])
    await goOn()
    await noDialog()

    const entered = await showPart(s, midterm)
    expect(entered).toMatchObject({ source: 'ADMIN', points: '37.25 من 40', examResult: { source: 'RESULT', points: '10 من 20' } })
    // Admin saw this result, so it does not wait for a decision (7.5)
    expect(await db.examResultDecision.count({ where: { examId: midterm, kind: 'KEPT' } })).toBe(1)
    fireEvent.click(named(texts.removeAdminGrade, name))
    fireEvent.click(inDialog(texts.removeAdminGrade))
    await screen.findByText(fillText(messages.warning.W49, { count: 1 }), {}, wait)
    await goOn()
    await noDialog()
    expect(await showPart(s, midterm)).toMatchObject({ source: 'RESULT', entered: false })
  })

  it('refuse an old page (15.8)', async () => {
    const s = await finalGrade()
    const { name } = await showPart(s, ACTIVITIES)
    await enter(s, s.students[0].e[KEY], ACTIVITIES, '16')
    fireEvent.click(named(texts.removeGrade, name))
    fireEvent.click(inDialog(texts.removeGrade))
    expect((await screen.findByRole('alert', {}, wait)).textContent).toBe(messages.academics.staleData)
  })

  it('end the release only after the warning (6.10)', async () => {
    const s = await finalGrade()
    const [{ e }] = s.students
    const isFinal = async () => (await enrollmentPage(db, e[KEY], new Date()))!.row.released
    render(<EndRelease enrollmentId={e[KEY]} />)
    fireEvent.click(button(texts.endRelease))
    await screen.findByText(fillText(messages.warning.W51, { count: 1 }), {}, wait)
    expect(await isFinal()).toBe(true)
    await goOn()
    await noDialog()
    expect(await isFinal()).toBe(false)
  })
})

describe('the list of the release page', () => {
  const offerings = async (s: School) => (await releasePage(db, { academicYearId: s.yearId, classId: s.c.id, ready: false, page: 1 }, new Date())).offerings
  const releases = (s: School) => db.gradeRelease.findMany({ where: { enrollmentId: { in: s.students.map((x) => x.e[KEY]) } } })
  const inDialog = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))

  it('releases the chosen offering, without the students that admin takes out, after its warnings (6.1, 6.4)', async () => {
    const s = await gradeSchool(3)
    await past(s)
    const [one, out] = s.students
    for (const student of [one, out]) await fill(s, student, KEY, 10, 20, '15')
    await logIn(s.admin)
    const list = await offerings(s)
    const view = render(<ReleaseList offerings={list} />)

    fireEvent.click(button(texts.release))
    expect((await screen.findByRole('alert', {}, wait)).textContent).toBe(texts.nothingReady)

    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(list[0].subject) }))
    const { fullName } = await db.user.findUniqueOrThrow({ where: { id: out.id } })
    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(fullName) }))
    // The choice stays when the filter shows other offerings
    view.rerender(<ReleaseList offerings={[]} />)
    screen.getByText(fillText(texts.chosenOfferings, { count: 1 }))
    fireEvent.click(button(texts.release))
    expect(screen.getByRole('dialog').textContent).toContain(fillText(texts.confirmRelease, { count: 1, subject: list[0].subject }))
    inDialog(texts.release)
    await screen.findByText(fillText(messages.warning.W47, { count: 1 }), {}, wait)
    expect(await releases(s)).toEqual([])
    await goOn()
    await screen.findByText(texts.releaseDone, {}, wait)
    expect((await releases(s)).map((r) => r.enrollmentId)).toEqual([one.e[KEY]])
  })

  it('counts the missing parts as zero, with W49 when the student sees it at once (6.6, 1.3)', async () => {
    const s = await gradeSchool(0)
    await past(s)
    // Joined after the midterm, whose results are out
    const late = await gradeStudent(s, [KEY], '2026-12-01')
    await sit(late.id, s.exams[KEY].final, 20)
    await enter(s, late.e[KEY], ACTIVITIES, '20')
    await logIn(s.admin)
    render(<ReleaseList offerings={await offerings(s)} />)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(texts.chooseAll) }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(texts.fillZero) }))
    expect(screen.getByRole('dialog').textContent).toContain(fillText(texts.confirmZero, { count: 1 }))
    inDialog(texts.fillZero)
    await screen.findByText(fillText(messages.warning.W49, { count: 1 }), {}, wait)
    expect(await db.enteredGrade.count({ where: { examId: s.exams[KEY].midterm } })).toBe(0)
    await goOn()
    await screen.findByText(texts.saved, {}, wait)
    expect((await offerings(s))[0]).toMatchObject({ notReady: [], ready: [{ enrollmentId: late.e[KEY] }] })
  })
})

describe('the form of the pass mark', () => {
  it('refuses a wrong number, and saves after the warnings (5.9, 5.10)', async () => {
    const s = await finalGrade() // 75
    const passMark = async () => (await db.academicYear.findUniqueOrThrow({ where: { id: s.yearId } })).passMark
    render(<PassMarkForm academicYearId={s.yearId} passMark={await passMark()} />)
    const type = (value: string) => {
      fireEvent.change(screen.getByRole('textbox'), { target: { value } })
      fireEvent.click(button(texts.savePassMark))
    }
    type('0')
    expect((await screen.findByRole('alert', {}, wait)).textContent).toBe(texts.passMarkInvalid)
    type('٨٠')
    // The year has the students of the tests above too, so the count is not fixed
    await screen.findByText((text) => text.startsWith(messages.warning.W50.split('{count}')[0]), {}, wait)
    expect(await passMark()).toBe(60)
    await goOn()
    await screen.findByText(messages.academics.new.saved, {}, wait)
    expect(await passMark()).toBe(80)
  })
})
