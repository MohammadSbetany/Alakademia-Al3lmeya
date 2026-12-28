// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { changeCountedYearAction, undoEnrollmentAction } from '@/app/actions/student-record'
import { EnrollmentActions } from '@/components/academics/EnrollmentActions'
import type { RecordEnrollment } from '@/lib/academics'
import { messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/app/actions/student-record', () => ({
  changeCountedYearAction: vi.fn(),
  endEnrollmentAction: vi.fn(),
  undoEnrollmentAction: vi.fn(),
}))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
afterEach(cleanup)

const { action, pages, studyYear, new: texts } = messages.academics
const OPEN: RecordEnrollment = {
  id: 'e1', subject: 'فقه', semester: 'FIRST', status: 'ACTIVE', countedStudyYear: 1, startedOn: '2026-09-01',
  ended: null, earlier: [], undoes: null, canUndo: false,
}
const ENDED: RecordEnrollment = {
  ...OPEN, status: 'ENDED', undoes: 'action-1', canUndo: true,
  ended: { kind: 'LEFT', day: '2026-10-01', by: null, reason: null },
}
const show = (enrollment: RecordEnrollment) =>
  render(<EnrollmentActions studentId="s1" enrollment={enrollment} startedOn="2026-09-01" today="2026-12-01" />)
const names = () => screen.queryAllByRole('button').map((b) => b.textContent)

describe('the actions of one subject', () => {
  it('shows only what is possible', () => {
    show(OPEN)
    expect(names()).toEqual([action.left, action.removed, pages.changeYear])
    expect(screen.getByRole('link', { name: `${texts.replaceSubject}: فقه` }).getAttribute('href')).toBe(
      '/admin/students/s1/subjects/add?replace=e1'
    )
    cleanup()
    show(ENDED)
    expect(names()).toEqual([action.undo, pages.changeYear])
    expect(screen.queryByRole('link')).toBeNull()
    cleanup()
    // Also when the class does not have the subject any more, or the whole membership ended
    show({ ...ENDED, canUndo: false })
    expect(names()).toEqual([pages.changeYear])
  })

  it('sends the new counted year together with the one that was shown', async () => {
    vi.mocked(changeCountedYearAction).mockResolvedValue({ success: true, data: null })
    show(OPEN)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${pages.changeYear}`) }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole<HTMLSelectElement>('combobox').value).toBe('1')
    fireEvent.change(dialog.getByRole('combobox'), { target: { value: '3' } })
    expect(dialog.getByRole('option', { name: studyYear[3] })).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: messages.ui.save }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(changeCountedYearAction).toHaveBeenCalledWith({
      enrollmentId: 'e1', countedStudyYear: 3, was: 1, confirmed: [],
    })
  })

  it('goes to the reason when it is missing, and ties the error to it', () => {
    show(OPEN)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${action.left}`) }))
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: action.left }))
    const reason = dialog.getByRole('textbox', { name: new RegExp(texts.reason) })
    expect(document.activeElement).toBe(reason)
    expect(reason.getAttribute('aria-describedby')).toBe(dialog.getByRole('alert').id)
  })

  it('undoes the action that was shown, only after the confirmation', async () => {
    vi.mocked(undoEnrollmentAction).mockResolvedValue({ success: true, data: null })
    show(ENDED)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${action.undo}`) }))
    expect(undoEnrollmentAction).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.ui.confirm }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(undoEnrollmentAction).toHaveBeenCalledWith({ enrollmentId: 'e1', undoes: 'action-1', confirmed: [] })
  })
})
