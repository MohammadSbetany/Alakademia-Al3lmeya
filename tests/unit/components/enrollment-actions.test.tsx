// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { undoEnrollmentAction } from '@/app/actions/student-record'
import { EnrollmentActions } from '@/components/academics/EnrollmentActions'
import type { RecordEnrollment } from '@/lib/academics'
import { messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/app/actions/student-record', () => ({ endEnrollmentAction: vi.fn(), undoEnrollmentAction: vi.fn() }))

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

const { action } = messages.academics
const OPEN: RecordEnrollment = {
  id: 'e1', subject: 'فقه', semester: 'FIRST', status: 'ACTIVE', countedStudyYear: 1, startedOn: '2026-09-01',
  ended: null, earlier: [], undoes: null, canUndo: false,
}
const ENDED: RecordEnrollment = {
  ...OPEN, status: 'ENDED', undoes: 'action-1', canUndo: true,
  ended: { kind: 'LEFT', day: '2026-10-01', by: null, reason: null },
}
const show = (enrollment: RecordEnrollment) =>
  render(<EnrollmentActions enrollment={enrollment} startedOn="2026-09-01" today="2026-12-01" />)
const names = () => screen.queryAllByRole('button').map((b) => b.textContent)

describe('the actions of one subject', () => {
  it('shows only what is possible', () => {
    show(OPEN)
    expect(names()).toEqual([action.left, action.removed])
    cleanup()
    show(ENDED)
    expect(names()).toEqual([action.undo])
    cleanup()
    // Also when the class does not have the subject any more, or the whole membership ended
    show({ ...ENDED, canUndo: false })
    expect(names()).toEqual([])
  })

  it('undoes the action that was shown, only after the confirmation', async () => {
    vi.mocked(undoEnrollmentAction).mockResolvedValue({ success: true, data: null })
    show(ENDED)
    fireEvent.click(screen.getByRole('button'))
    expect(undoEnrollmentAction).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.ui.confirm }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(undoEnrollmentAction).toHaveBeenCalledWith({ enrollmentId: 'e1', undoes: 'action-1', confirmed: [] })
  })
})
