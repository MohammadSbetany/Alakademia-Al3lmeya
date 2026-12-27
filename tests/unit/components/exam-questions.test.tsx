// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExamQuestions } from '@/components/exams/ExamQuestions'
import type { ExamPageQuestion } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'

const actions = vi.hoisted(() => ({ move: vi.fn(), remove: vi.fn(), points: vi.fn(), refresh: vi.fn(), correct: vi.fn() }))
vi.mock('@/app/actions/exam-questions', () => ({
  moveQuestionAction: actions.move, removeQuestionAction: actions.remove, setPointsAction: actions.points,
  refreshQuestionAction: actions.refresh, correctQuestionAction: actions.correct,
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

const texts = messages.exams
const labels = messages.examsNew
const OK = { success: true as const, data: null }

const question = (id: string, extra: Partial<ExamPageQuestion> = {}): ExamPageQuestion => ({
  id, questionId: `q-${id}`, version: 1, newerVersion: null, points: '1', text: `نص ${id}`, options: ['أ', 'ب', 'ج', 'د'],
  optionKeys: [1, 2, 3, 4], correctKey: 1, difficulty: 'EASY', hidden: false, removed: false, uses: [], usedElsewhere: false,
  ...extra,
})
const show = (questions: ExamPageQuestion[], canEdit = true, started = false, otherInBank: string[] = []) =>
  render(
    <ExamQuestions area="admin" examId="e" subjectId="s" started={started} otherInBank={otherInBank}
      questions={questions} totalPoints="3" canEdit={canEdit} />
  )
const number = (n: number) => fillText(labels.questionNumber, { number: n })
const button = (action: string, n: number) => screen.getByRole<HTMLButtonElement>('button', { name: `${action}: ${number(n)}` })

describe('the questions of an exam', () => {
  it('puts the keyboard back at the button of the question whose form was closed', async () => {
    show([question('a'), question('b')])
    fireEvent.click(button(messages.ui.edit, 2))
    fireEvent.click(screen.getByRole('button', { name: messages.ui.cancel }))
    await vi.waitFor(() => expect(document.activeElement).toBe(button(messages.ui.edit, 2)))
  })

  it('moves a question past the neighbour that the page shows, without the removed one', async () => {
    actions.move.mockResolvedValue(OK)
    show([question('a'), question('r', { removed: true }), question('b')])
    expect(button(labels.action.up, 1).disabled).toBe(true)
    expect(button(labels.action.down, 2).disabled).toBe(true)
    fireEvent.click(button(labels.action.up, 2))
    await vi.waitFor(() =>
      expect(actions.move).toHaveBeenCalledWith({ examId: 'e', examQuestionId: 'b', neighbourId: 'a', up: true, confirmed: [] })
    )
  })

  it('saves the points of one and of all, with what the page showed (8.7)', async () => {
    actions.points.mockResolvedValue({ success: false, error: 'exams.pointsInvalid', field: 'points' })
    show([question('a', { points: '2' }), question('b')])
    fireEvent.change(screen.getByRole('textbox', { name: `${labels.points}: ${number(1)}` }), { target: { value: '0' } })
    fireEvent.click(button(labels.savePoints, 1))
    const card = screen.getByRole('article', { name: 'نص a' })
    expect((await within(card).findByRole('alert')).textContent).toBe(texts.pointsInvalid)
    expect(actions.points).toHaveBeenLastCalledWith({ examId: 'e', seen: { a: '2' }, points: '0', confirmed: [] })
    expect(within(card).getByRole<HTMLInputElement>('textbox').value).toBe('0')

    actions.points.mockResolvedValue(OK)
    fireEvent.change(screen.getByRole('textbox', { name: labels.allPoints }), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('button', { name: labels.setAll }))
    await vi.waitFor(() =>
      expect(actions.points).toHaveBeenLastCalledWith({ examId: 'e', seen: { a: '2', b: '1' }, points: '3', confirmed: [] })
    )
  })

  it('removes, returns and refreshes', async () => {
    actions.remove.mockResolvedValue(OK)
    actions.refresh.mockRejectedValue(new Error('offline'))
    show([question('a', { newerVersion: 2 }), question('r', { removed: true })])
    fireEvent.click(button(texts.action.refreshQuestion, 1))
    await screen.findByText(messages.questionBank.connectionLost)
    expect(actions.refresh).toHaveBeenCalledWith({ examId: 'e', examQuestionId: 'a', seenVersion: 1, confirmed: [] })
    fireEvent.click(button(labels.action.remove, 1))
    await vi.waitFor(() => expect(actions.remove).toHaveBeenCalledWith({ examId: 'e', examQuestionId: 'a', take: true, confirmed: [] }))
    await vi.waitFor(() => expect(button(labels.action.remove, 1).getAttribute('aria-busy')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: `${texts.action.undo}: نص r` }))
    await vi.waitFor(() => expect(actions.remove).toHaveBeenCalledWith({ examId: 'e', examQuestionId: 'r', take: false, confirmed: [] }))
  })

  it('shows the warning of a started exam and sends the same again (10.1)', async () => {
    const warnings = [{ student: null, warnings: [{ code: 'W28', params: {} }], fingerprint: 'f' }]
    actions.remove.mockResolvedValueOnce({ success: false, warnings }).mockResolvedValueOnce(OK)
    show([question('a')])
    fireEvent.click(button(labels.action.remove, 1))
    await screen.findByText(messages.warning.W28)
    fireEvent.click(screen.getByRole('button', { name: messages.warning.continue }))
    await vi.waitFor(() => expect(actions.remove).toHaveBeenLastCalledWith({ examId: 'e', examQuestionId: 'a', take: true, confirmed: ['f'] }))
  })

  it('has no buttons without the right to change', () => {
    show([question('a', { newerVersion: 2 })], false)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})

describe('the correction of a question', () => {
  const save = () => fireEvent.click(screen.getByRole('button', { name: messages.ui.save }))
  const typeOption = (value: string) =>
    fireEvent.change(screen.getByLabelText(fillText(labels.option, { letter: 'ب' }), { exact: false }), { target: { value } })
  const alsoInBank = () => screen.getByRole<HTMLInputElement>('checkbox', { name: texts.alsoInBank })
  const sent = () => actions.correct.mock.lastCall![0]

  it('saves into the bank before a start, after the user saw the newer one there (8.10)', async () => {
    const bank = { ...question('a'), id: 'q-a', version: 5, text: 'نص البنك' }
    actions.correct
      .mockResolvedValueOnce({ success: false, reason: 'changedInBank', question: bank })
      .mockResolvedValueOnce({ success: true, data: { version: 6 } })
    show([question('a', { version: 3 })])
    fireEvent.click(button(messages.ui.edit, 1))
    expect(screen.queryByRole('checkbox')).toBeNull()
    typeOption('خيار جديد')
    save()
    await screen.findByText(texts.changedInBank)
    expect(sent()).toMatchObject({ examId: 'e', examQuestionId: 'a', seenVersion: 3, bankVersion: 3 })
    save()
    await screen.findByText(messages.questionBankNew.saved)
    expect(sent()).toMatchObject({ seenVersion: 3, bankVersion: 5 })
  })

  it('compares the options and the warnings after a start (10.4)', async () => {
    const warnings = ['W28', 'W35'].map((code) => ({ code, params: {} }))
    actions.correct
      .mockResolvedValueOnce({ success: false, warnings: [{ student: null, warnings, fingerprint: 'f' }] })
      .mockResolvedValueOnce({ success: true, data: { version: 2 } })
    show([question('a')], true, true)
    fireEvent.click(button(texts.action.correct, 1))
    expect(alsoInBank().checked).toBe(true)
    typeOption('خيار مصحح')
    save()
    const dialog = within(await screen.findByRole('dialog'))
    dialog.getByText(messages.warning.W28)
    dialog.getByText(messages.warning.W35)
    const rows = dialog.getAllByRole('row').map((row) => row.textContent)
    expect(rows.find((row) => row!.includes('خيار مصحح'))).toContain('ب') // The old and the new one side by side
    dialog.getByText(labels.oldOption)
    dialog.getByText(labels.newOption)
    fireEvent.click(dialog.getByRole('button', { name: messages.warning.continue }))
    await screen.findByText(messages.questionBankNew.saved)
    expect(sent()).toMatchObject({ bankVersion: 1, confirmed: ['f'] })
  })

  it('does not choose the bank when it has another version', async () => {
    actions.correct.mockResolvedValue({ success: true, data: { version: 2 } })
    show([question('a')], true, true, ['a'])
    fireEvent.click(button(texts.action.correct, 1))
    expect(alsoInBank().checked).toBe(false)
    typeOption('خيار مصحح')
    save()
    await screen.findByText(messages.questionBankNew.saved)
    expect(sent().bankVersion).toBeNull()
  })
})
