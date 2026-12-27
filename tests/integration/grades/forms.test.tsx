// @vitest-environment jsdom
import { clearCookies } from '../setup/next-mocks'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExamActions } from '@/components/exams/ExamActions'
import { PercentagesForm } from '@/components/grades/PercentagesForm'
import { db } from '@/lib/db'
import { percentagesPage } from '@/lib/db/queries/grade-pages'
import { fillText, messages } from '@/lib/i18n'
import { logIn } from '../setup/log-in'
import { comeFrom, newPerson } from '../setup/people'
import { fill, gradeSchool, past, release, type School } from './world'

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
const goOn = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.warning.continue }))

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
const changesShown = () => within(screen.getByRole('dialog')).getAllByRole('listitem')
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
    expect(changesShown()).toEqual([[await nameOf(s), '75', '65']])
    goOn()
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
        summary={{ name: '', classes: '', start: '', end: '', duration: 60, questions: 2, points: '20', intro: 0, startsAt: null }}
      />
    )
    fireEvent.click(button(messages.exams.action.cancel))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.exams.action.cancel }))
    await screen.findByText(fillText(messages.warning.W49, { count: 1 }), {}, wait)
    expect(changesShown()).toEqual([[await nameOf(s), '75', '55 من 60']])
  })
})
