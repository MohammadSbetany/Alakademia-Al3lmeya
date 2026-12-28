// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { reportExamQuestionAction, reportQuestionAction } from '@/app/actions/report-question'
import { ReportQuestion } from '@/components/practice/ReportQuestion'
import { messages } from '@/lib/i18n'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), unstable_rethrow: () => {} }))
vi.mock('@/app/actions/report-question', () => ({ reportExamQuestionAction: vi.fn(), reportQuestionAction: vi.fn() }))

const t = messages.questionReports
const action = vi.mocked(reportQuestionAction)
beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

const report = () => render(<ReportQuestion from={{ practiceExamId: 'p', place: 3 }} name="السؤال 3 من 5" reported={false} />)
const send = () => fireEvent.click(screen.getByRole('button', { name: messages.practiceNew.send }))
const idle = () => waitFor(() => expect(screen.getByRole('button', { name: messages.practiceNew.send }).getAttribute('aria-busy')).toBeNull())

it('keeps the text after an error, and says that it was sent', async () => {
  action.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce({ success: true, data: null })
  report()
  fireEvent.click(screen.getByRole('button', { name: `${t.action.report}: السؤال 3 من 5` }))
  const field = screen.getByLabelText(t.ask) as HTMLTextAreaElement
  fireEvent.change(field, { target: { value: 'الخيار الثاني صحيح أيضًا' } })
  send()
  await screen.findByText(messages.questionBank.connectionLost)
  expect(field.value).toBe('الخيار الثاني صحيح أيضًا')
  await idle()
  send()
  await screen.findByText(t.sent)
  expect(screen.getByText(t.done)).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
  expect(action).toHaveBeenLastCalledWith({ practiceExamId: 'p', place: 3, text: 'الخيار الثاني صحيح أيضًا' })
})

it('shows a missing text at the field, and loads the page again when the details are closed', async () => {
  action
    .mockResolvedValueOnce({ success: false, error: 'questionReports.textRequired', field: 'text' })
    .mockResolvedValueOnce({ success: false, error: 'practice.detailsGone' })
  report()
  fireEvent.click(screen.getByRole('button'))
  send()
  await screen.findByText(t.textRequired)
  expect(screen.getByLabelText(t.ask).getAttribute('aria-invalid')).toBe('true')
  expect(refresh).not.toHaveBeenCalled()
  await idle()
  send()
  await screen.findByText(messages.practice.detailsGone)
  expect(refresh).toHaveBeenCalled()
})

it('has no button for a question that was reported before', () => {
  render(<ReportQuestion from={{ practiceExamId: 'p', place: 1 }} name="x" reported />)
  expect(screen.getByText(t.done)).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
})

it('sends the exam and its question from the result of an exam (5.8)', async () => {
  vi.mocked(reportExamQuestionAction).mockResolvedValueOnce({ success: true, data: null })
  render(<ReportQuestion from={{ examId: 'e', questionId: 'q' }} name="x" reported={false} />)
  fireEvent.click(screen.getByRole('button'))
  fireEvent.change(screen.getByLabelText(t.ask), { target: { value: 'خطأ' } })
  send()
  await screen.findByText(t.sent)
  expect(reportExamQuestionAction).toHaveBeenCalledWith({ examId: 'e', questionId: 'q', text: 'خطأ' })
  expect(action).not.toHaveBeenCalled()
})
