// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { endMembershipAction, markAddedByMistakeAction, undoMembershipAction } from '@/app/actions/class-students'
import { MembershipActions } from '@/components/academics/MembershipActions'
import type { MembershipControls } from '@/lib/academics'
import { messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/app/actions/class-students', () => ({
  endMembershipAction: vi.fn(),
  markAddedByMistakeAction: vi.fn(),
  undoMembershipAction: vi.fn(),
}))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = () => {} // Not in jsdom
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
beforeEach(() => void vi.clearAllMocks())
afterEach(cleanup)

const texts = messages.academics
const OPEN: MembershipControls = {
  id: 'm1', classId: 'c1', canHaveResult: true, hasResult: false, studentId: 's1', studentName: 'مريم', className: 'صف أ', kind: 'MAIN', status: 'CURRENT',
  startedOn: '2026-09-01', endedOn: null, undoes: null, kept: [{ subject: 'نحو', className: 'صف ب' }],
}
const LEFT: MembershipControls = {
  ...OPEN, status: 'LEFT', endedOn: '2026-10-01', undoes: 'action-1', kept: [],
  movedTo: { membershipId: 'm2', className: 'صف ج' },
}
const show = (membership: MembershipControls, menu = false) =>
  render(<MembershipActions membership={membership} today="2026-12-01" menu={menu} />)
const label = (action: string) => `${action}: مريم (صف أ)`
const press = (action: string) => screen.queryByRole('button', { name: new RegExp(`^${action}:`) })
const inDialog = () => within(screen.getByRole('dialog'))

describe('the actions of a membership', () => {
  it('keeps the keyboard at the actions after leaving, whose button is gone', async () => {
    vi.mocked(endMembershipAction).mockResolvedValue({ success: true, data: null })
    const view = show(OPEN)
    press(texts.action.left)!.focus()
    fireEvent.click(press(texts.action.left)!)
    fireEvent.change(inDialog().getByRole('textbox'), { target: { value: 'سبب' } })
    fireEvent.click(inDialog().getByRole('button', { name: texts.action.left }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    view.rerender(<MembershipActions membership={LEFT} today="2026-12-01" />)
    await waitFor(() => expect(document.activeElement).not.toBe(document.body))
    expect(document.activeElement!.contains(press(texts.action.undo))).toBe(true)
  })

  it('offers leaving, removal, transfer and mistake while it is open', () => {
    show(OPEN)
    for (const action of [texts.action.left, texts.action.removed, texts.action.mistake]) {
      expect(press(action)).toBeTruthy()
    }
    expect(press(texts.action.undo)).toBeNull()
    expect(screen.getByRole('link', { name: label(texts.new.transfer) }).getAttribute('href')).toBe(
      '/admin/students/s1/transfer'
    )
  })

  it('links to the results page of the class, only while a result is possible', () => {
    const result = () => screen.queryByRole('link', { name: label(texts.new.recordResult) })
    show(OPEN)
    expect(result()!.getAttribute('href')).toBe('/admin/classes/c1/results')
    cleanup()
    show({ ...OPEN, hasResult: true })
    expect(screen.getByRole('link', { name: label(texts.pages.changeResult) })).toBeTruthy()
    cleanup()
    show({ ...OPEN, canHaveResult: false })
    expect(result()).toBeNull()
  })

  it('offers undo and mistake after it ended, and only undo for a mistake', () => {
    show(LEFT)
    expect(press(texts.action.left)).toBeNull()
    expect(press(texts.action.undo)).toBeTruthy()
    cleanup()
    show({ ...LEFT, status: 'MISTAKE' })
    expect(press(texts.action.mistake)).toBeNull()
    expect(press(texts.action.undo)).toBeTruthy()
  })

  it('fills in today, lists the subjects that stay, and needs a reason', async () => {
    vi.mocked(endMembershipAction).mockResolvedValue({ success: true, data: null })
    show(OPEN)
    fireEvent.click(press(texts.action.left)!)
    // Opening the dialog changes nothing
    expect(endMembershipAction).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog').textContent).toContain('نحو')
    expect(inDialog().getByLabelText<HTMLInputElement>(new RegExp(texts.new.endDate)).value).toBe('2026-12-01')
    fireEvent.click(inDialog().getByRole('button', { name: texts.action.left }))
    expect(endMembershipAction).not.toHaveBeenCalled()
    fireEvent.change(inDialog().getByLabelText(new RegExp(texts.new.reason)), { target: { value: 'سفر' } })
    fireEvent.click(inDialog().getByRole('button', { name: texts.action.left }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(endMembershipAction).toHaveBeenCalledWith({
      membershipId: 'm1', kind: 'LEFT', reason: 'سفر', endedOn: '2026-12-01',
    })
  })

  it('names the subjects that are gone after the undo, and offers "mistake" for the other class', async () => {
    vi.mocked(undoMembershipAction).mockResolvedValue({ success: true, data: { gone: ['فقه'] } })
    vi.mocked(markAddedByMistakeAction).mockResolvedValue({ success: true, data: null })
    show(LEFT)
    fireEvent.click(press(texts.action.undo)!)
    expect(undoMembershipAction).not.toHaveBeenCalled()
    fireEvent.click(inDialog().getByRole('button', { name: texts.pages.undoLast }))
    expect(await screen.findByText(texts.note.subjectGone.replace('{subject}', 'فقه'))).toBeTruthy()
    expect(undoMembershipAction).toHaveBeenCalledWith({ membershipId: 'm1', undoes: 'action-1', confirmed: [] })

    expect(screen.getByText(texts.pages.wasMovedTo.replace('{class}', 'صف ج'))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: texts.action.mistake }))
    fireEvent.click(inDialog().getByRole('button', { name: texts.action.mistake }))
    await waitFor(() =>
      expect(markAddedByMistakeAction).toHaveBeenCalledWith({ membershipId: 'm2', confirmed: [] })
    )
  })
})

describe('the actions of a membership in a menu (18.12)', () => {
  const trigger = () => screen.getByRole('button', { name: label(texts.action.menu) })
  const openMenu = () => fireEvent.click(trigger())
  const names = () => screen.getAllByRole('menuitem').map((item) => item.textContent)

  it('puts the same actions into one menu, the dangerous ones last', () => {
    show(OPEN, true)
    expect(screen.getAllByRole('button')).toEqual([trigger()])
    openMenu()
    expect(names()).toEqual([texts.new.transfer, texts.new.recordResult, texts.action.left, texts.action.removed, texts.action.mistake])
    const separator = screen.getByRole('separator')
    const after = separator.compareDocumentPosition(screen.getByRole('menuitem', { name: texts.action.left }))
    expect(after & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: texts.new.transfer }).getAttribute('href')).toBe('/admin/students/s1/transfer')
    expect(screen.getByRole('menuitem', { name: texts.new.recordResult }).getAttribute('href')).toBe('/admin/classes/c1/results')
    cleanup()
    show({ ...LEFT, canHaveResult: false }, true)
    openMenu()
    expect(names()).toEqual([texts.action.undo, texts.action.mistake])
  })

  it('has no menu when nothing can be done', () => {
    show({ ...LEFT, status: 'MISTAKE', undoes: null, canHaveResult: false }, true)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    [texts.action.left, texts.action.left],
    [texts.action.removed, texts.action.removed],
    [texts.action.mistake, texts.action.mistake],
  ])('asks before %s, and goes back to the button of the menu', (action, title) => {
    show(OPEN, true)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: action }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('dialog', { name: title }).textContent).toContain('مريم')
    fireEvent.click(inDialog().getByRole('button', { name: messages.ui.cancel }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    for (const change of [endMembershipAction, markAddedByMistakeAction]) expect(change).not.toHaveBeenCalled()
  })

  it('keeps the keyboard at the button after leaving', async () => {
    vi.mocked(endMembershipAction).mockResolvedValue({ success: true, data: null })
    const view = show(OPEN, true)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: texts.action.left }))
    fireEvent.change(inDialog().getByRole('textbox'), { target: { value: 'سبب' } })
    fireEvent.click(inDialog().getByRole('button', { name: texts.action.left }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    view.rerender(<MembershipActions membership={LEFT} today="2026-12-01" menu />)
    expect(document.activeElement).toBe(trigger())
  })
})
