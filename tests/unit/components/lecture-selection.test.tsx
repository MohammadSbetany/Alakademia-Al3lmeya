// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LectureSelection } from '@/components/lectures/LectureSelection'
import { fillText, messages } from '@/lib/i18n'
import type { AdminListItem } from '@/lib/lectures'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
const close = vi.fn()
const update = vi.fn()
vi.mock('@/app/actions/lectures', () => ({
  closeLecturesAction: (input: unknown) => close(input),
  updateLecturesAction: (input: unknown) => update(input),
}))
beforeEach(() => {
  vi.resetAllMocks()
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

const texts = messages.lectures
const item = (id: string, subject: string): AdminListItem => ({
  id, subject, classes: [], teachers: [], day: '2030-10-10', start: '10:00', end: '11:00', status: 'SCHEDULED',
  state: 'NOT_STARTED', outside: false,
})
const list = [item('a', 'فقه'), item('b', 'نحو')]
const shown = ({ id }: AdminListItem) => ({ id, day: '2030-10-10', start: '10:00', end: '11:00', status: 'SCHEDULED' })
const box = (subject: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: new RegExp(`^${subject}`) })
const count = (n: number) => screen.queryByText(fillText(texts.new.selected, { count: n }))
const click = (name: string | RegExp, inside: HTMLElement = document.body) =>
  act(async () => { fireEvent.click(within(inside).getByRole('button', { name, hidden: true })) })
const dialog = () => screen.getByRole('dialog', { hidden: true })

describe('the selection of lectures', () => {
  it('shows the actions only with a choice, and a new page empties it', () => {
    const page = render(<LectureSelection key="1" lectures={list} />)
    expect(screen.queryByRole('button', { name: texts.action.cancel })).toBeNull()
    fireEvent.click(box('فقه'))
    expect(count(1)).toBeTruthy()
    page.rerender(<LectureSelection key="2" lectures={list} />)
    expect(box('فقه').checked).toBe(false)
  })

  it.each([
    ['CANCELLED', texts.action.cancel],
    ['MISTAKE', texts.action.mistake],
  ])('sends %s after the question', async (status, action) => {
    close.mockResolvedValue({ success: true, data: null })
    render(<LectureSelection lectures={list} />)
    fireEvent.click(box('فقه'))
    fireEvent.click(box('نحو'))
    await click(action)
    expect(close).not.toHaveBeenCalled()
    await click(messages.ui.confirm, dialog())
    expect(close).toHaveBeenCalledWith({ lectures: list.map(shown), status, confirmed: [] })
    expect(box('فقه').checked).toBe(false)
  })

  it('gives new times, marks the refused lectures with their reason, and takes them out', async () => {
    update
      .mockResolvedValueOnce({ success: false, error: 'lectures.alreadyExists', refused: [{ id: 'b', error: 'lectures.alreadyExists' }] })
      .mockResolvedValueOnce({ success: true, data: null })
    render(<LectureSelection lectures={list} />)
    fireEvent.click(box('فقه'))
    fireEvent.click(box('نحو'))
    await click(texts.new.changeTimes)
    for (const [label, value] of [[texts.new.start, '12:00'], [texts.new.end, '13:00']]) {
      fireEvent.change(within(dialog()).getByLabelText(new RegExp(`^${label}`)), { target: { value } })
    }
    await click(messages.ui.confirm, dialog())

    expect((dialog() as HTMLDialogElement).open).toBe(false)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert').closest('article')!.textContent).toContain('نحو')
    await click(new RegExp(`^${texts.new.takeOut}: نحو`))
    expect(box('نحو').checked).toBe(false)
    expect(count(1)).toBeTruthy()

    await click(texts.new.changeTimes)
    await click(messages.ui.confirm, dialog())
    expect(update).toHaveBeenLastCalledWith({ lectures: [shown(list[0])], start: '12:00', end: '13:00', confirmed: [] })
  })
})
