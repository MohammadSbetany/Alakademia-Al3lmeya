// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CopyQuestions } from '@/components/exams/CopyQuestions'
import { NewExamQuestion } from '@/components/exams/NewExamQuestion'
import { QuestionPicker } from '@/components/exams/QuestionPicker'
import { RandomPicker } from '@/components/exams/RandomPicker'
import { fillText, messages } from '@/lib/i18n'
import type { BankRow } from '@/lib/question-bank'

const actions = vi.hoisted(() => ({ add: vi.fn(), copy: vi.fn(), random: vi.fn(), create: vi.fn() }))
vi.mock('@/app/actions/exam-questions', () => ({
  addQuestionsAction: actions.add, copyQuestionsAction: actions.copy, addNewQuestionAction: actions.create,
}))
vi.mock('@/app/actions/exam-picks', () => ({ randomQuestionsAction: actions.random }))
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

const labels = messages.examsNew
const added = (count: number) => fillText(labels.added, { count })
const button = (name: string) => screen.getByRole('button', { name })
const warnings = [{ student: null, warnings: [{ code: 'W28', params: {} }], fingerprint: 'f' }]

const row = (id: string, inExam = false): BankRow => ({
  id, version: 1, text: `نص ${id}`, options: ['أ', 'ب', 'ج', 'د'], optionKeys: [1, 2, 3, 4], correctKey: 1,
  difficulty: 'EASY', hidden: false, mine: false, inExam, uses: [], usedElsewhere: false,
})
const picker = (rows: BankRow[]) => (
  <QuestionPicker examId="e" rows={rows} emptyText="فارغ" pagination={null}>
    <p />
  </QuestionPicker>
)
const box = (id: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: `${labels.choose}: نص ${id}` })

describe('the selection from the bank', () => {
  it('keeps the choice while other questions are shown, and adds all of it (8.1)', async () => {
    actions.add.mockResolvedValueOnce({ success: false, warnings }).mockResolvedValueOnce({ success: true, data: { added: 2 } })
    const { rerender } = render(picker([row('a'), row('c', true)]))
    expect(within(screen.getByRole('article', { name: 'نص c' })).getByText(messages.exams.inExam)).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: `${labels.choose}: نص c` })).toBeNull()
    fireEvent.click(box('a'))
    rerender(picker([row('b')])) // Another page or search
    fireEvent.click(box('b'))
    screen.getByText(fillText(labels.selected, { count: 2 }))
    fireEvent.click(button(labels.addSelected))
    await screen.findByText(messages.warning.W28)
    fireEvent.click(await screen.findByRole('button', { name: messages.warning.continue })) // The text comes before the dialog opens
    await screen.findByText(added(2))
    expect(actions.add).toHaveBeenLastCalledWith({ examId: 'e', questionIds: ['a', 'b'], confirmed: ['f'] })
    expect(box('b').checked).toBe(false)
  })

  it('keeps the choice after a lost connection', async () => {
    actions.add.mockRejectedValue(new Error('offline'))
    render(picker([row('a')]))
    fireEvent.click(box('a'))
    fireEvent.click(button(labels.addSelected))
    await screen.findByText(messages.questionBank.connectionLost)
    expect(box('a').checked).toBe(true)
  })
})

describe('the random selection', () => {
  const count = (level: string) => screen.getByLabelText(fillText(labels.countOf, { level }))

  it('shows the questions before they are added (8.2)', async () => {
    actions.random.mockResolvedValue({ success: true, data: { rows: [row('a'), row('b')] } })
    actions.add.mockResolvedValue({ success: true, data: { added: 2 } })
    render(<RandomPicker examId="e" />)
    fireEvent.change(count(messages.questionBank.difficulty.EASY), { target: { value: '2' } })
    fireEvent.click(screen.getByLabelText(labels.includeUsed))
    fireEvent.click(button(messages.exams.action.random))
    await screen.findByRole('article', { name: 'نص b' })
    expect(actions.random).toHaveBeenCalledWith({ examId: 'e', easy: '2', medium: '', hard: '', includeUsed: true })
    expect(actions.add).not.toHaveBeenCalled()
    fireEvent.click(button(labels.addThese))
    await screen.findByText(added(2))
    expect(actions.add).toHaveBeenCalledWith({ examId: 'e', questionIds: ['a', 'b'], confirmed: [] })
    expect(screen.queryByRole('article')).toBeNull()
  })

  it('says how many there are when these are not enough (8.4)', async () => {
    actions.random.mockResolvedValue({ success: false, error: 'exams.notEnough', params: { easy: '1', medium: '0', hard: '3' } })
    render(<RandomPicker examId="e" />)
    fireEvent.click(button(messages.exams.action.random))
    await screen.findByText(fillText(messages.exams.notEnough, { easy: 1, medium: 0, hard: 3 }))
  })
})

it('copies from the chosen exam only when it has something to add (8.6)', async () => {
  actions.copy.mockResolvedValue({ success: true, data: { added: 3 } })
  render(
    <CopyQuestions
      examId="e"
      sources={[{ id: 'x', label: 'الأول', questions: 3, available: 3 }, { id: 'y', label: 'الثاني', questions: 2, available: 0 }]}
    />
  )
  expect(screen.getByRole<HTMLInputElement>('radio', { name: /الثاني/ }).disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: messages.exams.action.copy }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('radio', { name: /الأول/ }))
  fireEvent.click(button(messages.exams.action.copy))
  await screen.findByText(added(3))
  expect(actions.copy).toHaveBeenCalledWith({ examId: 'e', fromExamId: 'x', confirmed: [] })
})

it('writes a new question, and shows the twin of the bank (8.5)', async () => {
  const twin = { ...row('t'), hidden: false }
  actions.create
    .mockResolvedValueOnce({ success: false, reason: 'similar', question: twin })
    .mockResolvedValueOnce({ success: true, data: { added: 1 } })
  render(<NewExamQuestion examId="e" bankPath="/teacher/question-bank/s" />)
  fireEvent.click(button(messages.questionBank.action.add))
  fireEvent.change(screen.getByLabelText(labels.questionText, { exact: false }), { target: { value: 'ما؟' } })
  fireEvent.click(button(messages.ui.save))
  await screen.findByText(messages.questionBank.similar)
  expect(screen.getByRole('link', { name: messages.questionBankNew.open }).getAttribute('href'))
    .toBe('/teacher/question-bank/s/questions/t')
  fireEvent.click(button(messages.questionBank.action.addAnyway))
  await screen.findByText(added(1))
  const [first, second] = actions.create.mock.calls.map(([input]) => input)
  expect(second).toEqual({ ...first, addAnyway: true })
  await waitFor(() => expect(button(messages.questionBank.action.add)).toBeTruthy())
})
