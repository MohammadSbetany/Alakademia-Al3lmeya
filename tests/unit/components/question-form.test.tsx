// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddQuestion } from '@/components/question-bank/AddQuestion'
import { QuestionActions } from '@/components/question-bank/QuestionActions'
import { fillText, messages } from '@/lib/i18n'
import type { BankQuestion } from '@/lib/question-bank/outcome'

const actions = vi.hoisted(() => ({ create: vi.fn(), edit: vi.fn(), hide: vi.fn() }))
vi.mock('@/app/actions/question-bank', () => ({
  createQuestionAction: actions.create,
  editQuestionAction: actions.edit,
  setHiddenAction: actions.hide,
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), usePathname: () => '/' }))

// Tells React that these are tests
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

const texts = messages.questionBank
const labels = messages.examsNew
const OK = { success: true as const, data: null }
const button = (name: string) => screen.getByRole('button', { name })
const field = (name: string) => screen.getByLabelText(name, { exact: false }) as HTMLTextAreaElement
const questionText = () => field(labels.questionText)
const option = (letter: string) => field(fillText(labels.option, { letter }))
const correct = () => screen.getAllByRole('radio') as HTMLInputElement[]
const type = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } })

const twin: BankQuestion = {
  id: 'other', version: 3, hidden: true, text: 'السؤال الموجود', options: ['أ1', 'ب1', 'ج1', 'د1'],
  optionKeys: [1, 2, 3, 4], correctKey: 2, difficulty: 'HARD',
}

function openForm() {
  render(<AddQuestion base="/admin/question-bank" subjectId="s" newId="n" />)
  fireEvent.click(button(texts.action.add))
}

function fill() {
  type(questionText(), 'ما الجواب؟')
  for (const letter of ['أ', 'ب', 'ج', 'د']) type(option(letter), `خيار ${letter}`)
  fireEvent.click(correct()[1])
}

const values = { text: 'ما الجواب؟', options: ['خيار أ', 'خيار ب', 'خيار ج', 'خيار د'], correct: 1, difficulty: 'MEDIUM' as const }
const expectValuesKept = () => {
  expect(questionText().value).toBe(values.text)
  expect(option('د').value).toBe('خيار د')
  expect(correct()[1].checked).toBe(true)
}

describe('adding a question', () => {
  it('has "medium" chosen and no correct answer (3.2)', () => {
    openForm()
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('MEDIUM')
    expect(correct().map((radio) => radio.checked)).toEqual([false, false, false, false])
  })

  it('sends the values and closes the form', async () => {
    actions.create.mockResolvedValue({ success: true, data: { id: 'n' } })
    openForm()
    fill()
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(messages.questionBankNew.saved)
    expect(actions.create).toHaveBeenCalledWith({ id: 'n', subjectId: 's', content: values, addAnyway: false })
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it.each(['textRequired', 'optionsRequired', 'correctRequired', 'equalOptions', 'tooLong'] as const)(
    'keeps the values with the error %s (3.3)',
    async (error) => {
      actions.create.mockResolvedValue({ success: false, error: `questionBank.${error}` })
      openForm()
      fill()
      fireEvent.click(button(messages.ui.save))
      await screen.findByText(texts[error])
      expect(screen.getAllByText(texts[error])).toHaveLength(1)
      expectValuesKept()
    }
  )

  it('moves to the field that is wrong, which can be far above the button', async () => {
    actions.create.mockResolvedValue({ success: false, error: 'questionBank.textRequired' })
    openForm()
    fireEvent.click(button(messages.ui.save))
    await waitFor(() => expect(document.activeElement).toBe(questionText()))
  })

  it('marks only the empty options, each with the text of the error', async () => {
    actions.create.mockResolvedValue({ success: false, error: 'questionBank.optionsRequired' })
    openForm()
    type(questionText(), 'سؤال')
    type(option('أ'), 'خيار')
    fireEvent.click(button(messages.ui.save))
    const error = await screen.findByRole('alert')
    expect(option('أ').getAttribute('aria-describedby')).toBeNull()
    expect(option('ب').getAttribute('aria-invalid')).toBe('true')
    expect(option('ب').getAttribute('aria-describedby')).toBe(error.id)
    await waitFor(() => expect(document.activeElement).toBe(option('ب')))
  })

  it('keeps the values without a connection (3.9)', async () => {
    actions.create.mockRejectedValue(new TypeError('Failed to fetch'))
    openForm()
    fill()
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(texts.connectionLost)
    expectValuesKept()
  })

  it('shows the same question above the values, without a way to add it (3.7)', async () => {
    actions.create.mockResolvedValue({ success: false, reason: 'duplicate', question: twin })
    openForm()
    fill()
    fireEvent.click(button(messages.ui.save))
    const message = await screen.findByText(texts.duplicate)
    const shown = screen.getByRole('article')
    expect(shown.textContent).toContain(twin.text)
    expect(shown.textContent).toContain(texts.hidden)
    expect(message.compareDocumentPosition(questionText()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: texts.action.addAnyway })).toBeNull()
    expectValuesKept()
  })

  it('adds a similar question only after "add the question" (3.8)', async () => {
    actions.create
      .mockResolvedValueOnce({ success: false, reason: 'similar', question: twin })
      .mockResolvedValueOnce({ success: true, data: { id: 'n' } })
    openForm()
    fill()
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(texts.similar)
    fireEvent.click(button(texts.action.addAnyway))
    await screen.findByText(messages.questionBankNew.saved)
    expect(actions.create).toHaveBeenLastCalledWith({ id: 'n', subjectId: 's', content: values, addAnyway: true })
  })

  it('asks again when the values change after "similar"', async () => {
    actions.create.mockResolvedValue({ success: false, reason: 'similar', question: twin })
    openForm()
    fill()
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(texts.similar)
    type(questionText(), 'سؤال آخر')
    expect(screen.queryByRole('button', { name: texts.action.addAnyway })).toBeNull()
  })
})

const content = { ...values }
const exams = [{ href: '/admin/exams/e1', label: 'امتحان نصفي، الفصل الأول', version: 1 }]
const actionsOf = (props: Partial<Parameters<typeof QuestionActions>[0]> = {}) => (
  <QuestionActions
    id="q" version={1} content={content} hidden={false} canHide exams={exams}
    questionsPath="/admin/question-bank/s/questions" {...props}
  />
)

describe('the question page', () => {
  it('lists after an edit the exams that did not change (4.4)', async () => {
    actions.edit.mockResolvedValue({ success: true, data: { version: 2 } })
    const page = render(actionsOf())
    expect(screen.queryByText(texts.unchangedInExams)).toBeNull()
    fireEvent.click(button(messages.ui.edit))
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(messages.questionBankNew.saved)
    page.rerender(actionsOf({ version: 2 })) // What the server sends with the answer
    expect(screen.getByText(texts.unchangedInExams)).toBeDefined()
    expect(screen.getByRole('link', { name: exams[0].label }).getAttribute('href')).toBe(exams[0].href)
    expect(actions.edit).toHaveBeenCalledWith({ id: 'q', seenVersion: 1, content, addAnyway: false })
  })

  it('shows the version that somebody else saved, and keeps the values (4.8)', async () => {
    actions.edit.mockResolvedValue({ success: false, reason: 'changed', question: twin })
    render(actionsOf())
    fireEvent.click(button(messages.ui.edit))
    type(questionText(), 'نصي الجديد')
    fireEvent.click(button(messages.ui.save))
    await screen.findByText(messages.academics.staleData)
    expect(screen.getByRole('article').textContent).toContain(twin.text)
    expect(questionText().value).toBe('نصي الجديد')
  })

  it.each([
    [false, texts.action.hide, labels.confirm.hideQuestion],
    [true, texts.action.show, labels.confirm.showQuestion],
  ])('asks before it changes "hidden" from %s (4.5)', async (hidden, action, question) => {
    actions.hide.mockResolvedValue(OK)
    render(actionsOf({ hidden }))
    fireEvent.click(button(action))
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain(question)
    expect(actions.hide).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: messages.ui.confirm }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(actions.hide).toHaveBeenCalledWith({ id: 'q', hidden: !hidden })
  })

  it('has no button to hide a question that the teacher may not hide', () => {
    render(actionsOf({ canHide: false }))
    expect(screen.queryByRole('button', { name: texts.action.hide })).toBeNull()
  })
})

describe('the keyboard focus after the form closed', () => {
  const focused = (name: string) => waitFor(() => expect(document.activeElement).toBe(button(name)))

  it('is at "add a question" after saving and after cancelling', async () => {
    actions.create.mockResolvedValue({ success: true, data: { id: 'n' } })
    openForm()
    fill()
    fireEvent.click(button(messages.ui.save))
    await focused(texts.action.add)
    fireEvent.click(button(texts.action.add))
    fireEvent.click(button(messages.ui.cancel))
    await focused(texts.action.add)
  })

  it('is at "edit" after saving and after cancelling', async () => {
    actions.edit.mockResolvedValue({ success: true, data: { id: 'q' } })
    render(actionsOf())
    expect(document.activeElement).toBe(document.body)
    for (const close of [messages.ui.save, messages.ui.cancel]) {
      fireEvent.click(button(messages.ui.edit))
      fireEvent.click(button(close))
      await focused(messages.ui.edit)
    }
  })
})
