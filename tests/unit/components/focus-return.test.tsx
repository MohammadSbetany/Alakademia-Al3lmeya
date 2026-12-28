// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { SubjectList } from '@/components/academics/SubjectList'
import { NewExamQuestion } from '@/components/exams/NewExamQuestion'
import { ImportList } from '@/components/question-bank/ImportList'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { messages } from '@/lib/i18n'

const hide = vi.hoisted(() => vi.fn())
vi.mock('@/app/actions/subjects', () => ({
  createSubjectAction: vi.fn(), updateSubjectAction: vi.fn(), deleteSubjectAction: vi.fn(),
}))
vi.mock('@/app/actions/classes', () => ({ deleteClassAction: vi.fn() }))
vi.mock('@/app/actions/academic-years', () => ({ deleteAcademicYearAction: vi.fn() }))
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
  const view = render(<ImportList subjectId="s" imports={[row]} />)
  const open = screen.getByRole('button', { name: `${messages.questionImport.action.hide}: ${row.fileName}` })
  open.focus()
  fireEvent.click(open)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.questionImport.action.hide }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  // The page arrives with the new numbers
  view.rerender(<ImportList subjectId="s" imports={[{ ...row, visible: 0 }]} />)
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: row.fileName })))
})

it('is at "rename" of a subject after cancelling', async () => {
  render(<SubjectList subjects={[{ id: 's', name: 'فقه', stopped: false, empty: false }]} />)
  const rename = () => screen.getByRole('button', { name: `${messages.academics.pages.rename}: فقه` })
  fireEvent.click(rename())
  fireEvent.click(screen.getByRole('button', { name: messages.ui.cancel }))
  await waitFor(() => expect(document.activeElement).toBe(rename()))
})

/** The new page after the action of a button has no such button any more */
describe('a button that goes away', () => {
  type Shown = { row?: boolean; first?: boolean; disabled?: boolean; dialog?: boolean }
  const Page = ({ row = true, first = true, disabled = false, dialog = false }: Shown) => (
    <main>
      <ul data-testid="list">
        {row && (
          <li data-testid="row">
            {first && <Button disabled={disabled}>first</Button>}
            <Button>second</Button>
          </li>
        )}
      </ul>
      <div data-testid="place">
        <ConfirmDialog open={dialog} title="title" description="" confirmLabel="yes" pending={false} onConfirm={() => {}} onClose={() => {}} />
      </div>
    </main>
  )
  const start = (shown: Shown = {}) => {
    const view = render(<Page {...shown} />)
    screen.getByRole('button', { name: 'first' }).focus()
    return (next: Shown) => view.rerender(<Page {...next} />)
  }
  const isAt = (id: string) => waitFor(() => expect(document.activeElement).toBe(screen.getByTestId(id)))

  it('leaves the focus at its row', async () => {
    start()({ first: false })
    await isAt('row')
    // Only for this moment: a later click on the row must not take the focus
    screen.getByRole('button', { name: 'second' }).focus()
    expect(screen.getByTestId('row').hasAttribute('tabindex')).toBe(false)
  })

  it('leaves the focus at the list when its whole row is gone', async () => {
    start()({ row: false })
    await isAt('list')
  })

  it('leaves the focus at its row when it is disabled', async () => {
    start()({ disabled: true })
    await isAt('row')
  })

  it('leaves the focus at the list when the dialog closes later, or together with it', async () => {
    const show = start()
    show({ dialog: true })
    show({ dialog: true, row: false })
    expect(document.activeElement?.textContent).toBe(messages.ui.cancel)
    show({ row: false })
    await isAt('place')
    cleanup()
    const again = start()
    again({ dialog: true })
    again({ row: false })
    await waitFor(() => expect(document.activeElement).not.toBe(document.body))
  })

  it('does nothing when the focus is somewhere else, or another page opens', async () => {
    const show = start()
    screen.getByRole('button', { name: 'second' }).focus()
    show({ first: false })
    await Promise.resolve()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'second' }))
    cleanup()
    const away = start()
    history.pushState(null, '', '/other')
    away({ row: false })
    await Promise.resolve()
    expect(document.activeElement).toBe(document.body)
    history.pushState(null, '', '/')
  })
})
