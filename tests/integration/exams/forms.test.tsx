// @vitest-environment jsdom
import { clearCookies } from '../setup/next-mocks'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { AddExam } from '@/components/exams/AddExam'
import { ExamActions } from '@/components/exams/ExamActions'
import { db } from '@/lib/db'
import { ACTIVITIES } from '@/lib/grades'
import { messages } from '@/lib/i18n'
import { enter, release } from '../grades/world'
import { logIn } from '../setup/log-in'
import { comeFrom, newPerson } from '../setup/people'
import { published, school, type School } from './world'

// The forms with their real Server Actions: each one sends exactly the fields that the strict schema takes.
// The actions use the real clock, and the exams of `school()` were in November 2026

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

const { action } = messages.exams
const button = (name: string) => screen.getByRole('button', { name })
const inDialog = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name })
// A text of the warning can be on the page a moment before its dialog opens, while the empty first dialog is still open
const goOn = async () => fireEvent.click(await waitFor(() => inDialog(messages.warning.continue), wait))
const exam = (id: string) => db.exam.findUniqueOrThrow({ where: { id } })
const seesGrades = (count: number) => messages.warning.W49.replace('{count}', String(count))
const wait = { timeout: 15_000 }

const actionsOf = (s: School, kind: 'unpublish' | 'restore' | 'cancel') => render(
  <ExamActions
    examId={s.midterm} started={false} allowed={{ publish: false, unpublish: false, cancel: false, restore: false, [kind]: true }}
    summary={{ name: '', classes: '', start: '', end: '', duration: 60, questions: 1, points: '1', intro: 0, startsAt: null, now: '' }}
  />
)

it('back to a draft, cancel and restore: the warnings of the grades, and then it is saved', async () => {
  const s = await school()
  await published(s, 1)
  await logIn(s.admin)
  // Nobody took it and the results are out, so both students see a 0
  actionsOf(s, 'cancel')
  fireEvent.click(button(action.cancel))
  fireEvent.click(inDialog(action.cancel))
  await screen.findByText(seesGrades(2), {}, wait)
  expect((await exam(s.midterm)).cancelledAt).toBeNull()
  await goOn()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), wait)
  expect((await exam(s.midterm)).cancelledAt).not.toBeNull()

  cleanup()
  actionsOf(s, 'restore')
  fireEvent.click(button(action.undo))
  fireEvent.click(inDialog(messages.examsNew.confirm.restoreTitle))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), wait)
  expect(await exam(s.midterm)).toMatchObject({ cancelledAt: null, publishedAt: null })

  cleanup()
  await published(s, 1)
  actionsOf(s, 'unpublish')
  fireEvent.click(button(action.unpublish))
  fireEvent.click(inDialog(action.unpublish))
  await screen.findByText(seesGrades(2), {}, wait)
  await goOn()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), wait)
  expect((await exam(s.midterm)).publishedAt).toBeNull()
})

it('a teacher gets a text without names when the exam is a part of a final grade', async () => {
  const s = await school()
  await published(s, 1)
  await finalGrade(s)
  await logIn(s.teacher)
  actionsOf(s, 'unpublish')
  fireEvent.click(button(action.unpublish))
  fireEvent.click(inDialog(action.unpublish))
  expect((await screen.findByRole('alert', {}, wait)).textContent).toBe(messages.grades.alreadyReleased)
  expect((await exam(s.midterm)).publishedAt).not.toBeNull()
})

it('a new exam with a percentage: the dialog, and then the page of the new exam', async () => {
  const s = await school()
  await published(s, 1)
  await finalGrade(s)
  await logIn(s.admin)
  render(<AddExam area="admin" offeringId={s.offeringId} />)
  fireEvent.click(button(action.add))
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } })
  type(messages.examsNew.name, 'إضافي')
  type(messages.examsNew.percentage, '١٠')
  fireEvent.click(button(messages.ui.save))
  await screen.findByText(messages.warning.W51.replace('{count}', '1'), {}, wait)
  const added = () => db.exam.findMany({ where: { offeringId: s.offeringId, type: 'ADDITIONAL' } })
  expect(await added()).toEqual([])
  await goOn()
  await waitFor(() => expect(push).toHaveBeenCalledOnce(), wait)
  const [{ id, percentage }] = await added()
  expect([push.mock.calls[0][0], percentage.toString()]).toEqual([`/admin/exams/${id}`, '10'])
})

/** The first student: 0 in the midterm that nobody took, and grades of admin for the rest */
async function finalGrade(s: School) {
  const { id } = await db.enrollment.findFirstOrThrow({ where: { studentId: s.students[0] } })
  await enter(s, id, s.final, '30')
  await enter(s, id, ACTIVITIES, '15')
  await release(s, id, new Date())
}
