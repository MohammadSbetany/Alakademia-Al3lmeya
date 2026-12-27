// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { NewExamQuestion } from '@/components/exams/NewExamQuestion'
import { ImportList } from '@/components/question-bank/ImportList'
import { messages } from '@/lib/i18n'

const hide = vi.hoisted(() => vi.fn())
vi.mock('@/app/actions/exam-questions', () => ({ addNewQuestionAction: vi.fn() }))
vi.mock('@/app/actions/question-bank', () => ({ createQuestionAction: vi.fn(), editQuestionAction: vi.fn() }))
vi.mock('@/app/actions/question-import', () => ({ hideImportAction: hide }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), usePathname: () => '/' }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

it('is at "add a question" of an exam after cancelling', async () => {
  render(<NewExamQuestion examId="e" bankPath="/teacher/question-bank/s" />)
  const add = () => screen.getByRole('button', { name: messages.questionBank.action.add })
  fireEvent.click(add())
  fireEvent.click(screen.getByRole('button', { name: messages.ui.cancel }))
  await waitFor(() => expect(document.activeElement).toBe(add()))
})

it('is at the name of the file after its whole import was hidden', async () => {
  hide.mockResolvedValue({ success: true, data: null })
  const row = { id: 'i', fileName: 'أسئلة.docx', date: '1/1', admin: 'المدير', count: 3, visible: 3 }
  const view = render(<ImportList imports={[row]} />)
  const open = screen.getByRole('button', { name: `${messages.questionImport.action.hide}: ${row.fileName}` })
  open.focus()
  fireEvent.click(open)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.ui.confirm }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  // The page arrives with the new numbers
  view.rerender(<ImportList imports={[{ ...row, visible: 0 }]} />)
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: row.fileName })))
})
