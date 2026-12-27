// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LectureForm } from '@/components/lectures/LectureForm'
import { messages } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), unstable_rethrow: vi.fn() }))
const create = vi.fn()
const update = vi.fn()
vi.mock('@/app/actions/lectures', () => ({
  createLecturesAction: (input: unknown) => create(input),
  updateLecturesAction: (input: unknown) => update(input),
}))
beforeEach(() => {
  vi.resetAllMocks()
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

const texts = messages.lectures
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(new RegExp(`^${label}`))
const fill = () => {
  for (const [label, value] of [[texts.new.date, '2030-10-10'], [texts.new.start, '10:00'], [texts.new.end, '11:00']]) {
    fireEvent.change(field(label), { target: { value } })
  }
}
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name, hidden: true })) })

describe('the form of one lecture', () => {
  it('has only the date and the two times', () => {
    const { container } = render(<LectureForm offeringId="o" />)
    expect([...container.querySelectorAll('input')].map((input) => input.type)).toEqual(['date', 'time', 'time'])
  })

  it('shows each error at its field', async () => {
    create.mockResolvedValueOnce({ success: false, error: 'lectures.endBeforeStart', field: 'end' })
    render(<LectureForm offeringId="o" />)
    fill()
    await click(texts.action.add)
    expect(field(texts.new.end).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText(texts.endBeforeStart)).toBeTruthy()
    expect(push).not.toHaveBeenCalled()
  })

  it('keeps the values with "back", saves with "continue", and saves once', async () => {
    const warnings = [{ student: null, fingerprint: 'f'.repeat(64), warnings: [{ code: 'W20', params: { slots: [
      { day: '2020-01-01', start: '10:00', end: '11:00' }, { day: '2020-01-02', start: '10:00', end: '11:00' },
    ] } }] }]
    create.mockResolvedValueOnce({ success: false, warnings }).mockResolvedValueOnce({ success: false, warnings })
    create.mockResolvedValueOnce({ success: true, data: { ids: ['new'] } })
    render(<LectureForm offeringId="o" />)
    fill()
    await click(texts.action.add)
    // The list of dates of the warning
    expect(within(screen.getByRole('dialog', { hidden: true })).getAllByRole('listitem', { hidden: true })).toHaveLength(3)
    await click(messages.ui.cancel)
    expect(field(texts.new.date).value).toBe('2030-10-10')

    await click(texts.action.add)
    await click(messages.warning.continue)
    expect(create).toHaveBeenLastCalledWith({
      offeringId: 'o', lectures: [{ day: '2030-10-10', start: '10:00', end: '11:00' }], confirmed: ['f'.repeat(64)],
    })
    expect(push).toHaveBeenCalledWith('/admin/lectures/new')
    fireEvent.submit(field(texts.new.date).closest('form')!)
    expect(create).toHaveBeenCalledTimes(3)
  })

  it('changes a lecture as the page showed it', async () => {
    const lecture = { id: 'l', day: '2030-10-10', start: '10:00', end: '11:00', status: 'SCHEDULED' as const }
    update.mockResolvedValue({ success: true, data: null })
    render(<LectureForm lecture={lecture} />)
    fireEvent.change(field(texts.new.end), { target: { value: '12:00' } })
    await click(messages.ui.save)
    expect(update).toHaveBeenCalledWith({ lectures: [lecture], day: '2030-10-10', start: '10:00', end: '12:00', confirmed: [] })
    expect(push).toHaveBeenCalledWith('/admin/lectures/l')
  })
})
