// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WeeklyPreview } from '@/components/lectures/WeeklyPreview'
import { fillText, formatDay, messages } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), unstable_rethrow: vi.fn() }))
const create = vi.fn()
vi.mock('@/app/actions/lectures', () => ({ createLecturesAction: (input: unknown) => create(input) }))
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

const texts = messages.lectures
const slot = (day: string) => ({ day, start: '10:00', end: '11:00' })
const preview = {
  create: [{ ...slot('2030-10-06'), codes: [] }, { ...slot('2030-10-13'), codes: ['W19' as const, 'W22' as const] }],
  exists: [slot('2030-10-20')],
}
const page = (
  <WeeklyPreview offeringId="o" subjectId="s" from="2030-10-01" to="2030-10-31"
    times={[{ weekday: 0, start: '10:00', end: '11:00' }]} preview={preview} />
)
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
const selected = (count: number) => screen.getByText(fillText(texts.new.selected, { count }))

describe('the weekly preview', () => {
  it('lists every lecture with its warnings, and the existing ones without a box', () => {
    render(page)
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    expect(screen.getByText(texts.new.warningName.W19)).toBeTruthy()
    expect(screen.getByText(texts.new.warningName.W22)).toBeTruthy()
    expect(screen.getByText(texts.exists).closest('li')!.textContent).toContain(formatDay('2030-10-20'))
    selected(2)
  })

  it('creates the ticked lectures only, without a holiday', async () => {
    create.mockResolvedValue({ success: true, data: { ids: ['x'] } })
    render(page)
    fireEvent.click(screen.getAllByRole('checkbox')[1])
    selected(1)
    await click(texts.new.create)
    expect(create).toHaveBeenCalledWith({ offeringId: 'o', lectures: [slot('2030-10-06')], confirmed: [] })
    expect(push).toHaveBeenCalledWith('/admin/lectures?from=2030-10-01&to=2030-10-31&subject=s')
  })

  it('puts several weekly times in the address, and hides an old preview', async () => {
    render(page)
    await click(texts.new.addTime)
    expect(screen.queryByRole('button', { name: texts.new.create })).toBeNull()
    const second = screen.getAllByRole('group')[0]
    const [, start] = within(second).getAllByLabelText(new RegExp(`^${texts.new.start}`))
    const [, end] = within(second).getAllByLabelText(new RegExp(`^${texts.new.end}`))
    fireEvent.change(within(second).getAllByLabelText(texts.new.weekday)[1], { target: { value: '2' } })
    fireEvent.change(start, { target: { value: '16:30' } })
    fireEvent.change(end, { target: { value: '18:00' } })
    await click(texts.new.preview)
    expect(push).toHaveBeenCalledWith(
      '/admin/offerings/o/lectures/weekly?from=2030-10-01&to=2030-10-31&t=0-1000-1100&t=2-1630-1800', { scroll: false })
  })

  it('shows only the text of an error', () => {
    render(<WeeklyPreview offeringId="o" subjectId="s" from="" to="" times={[]} preview={{ error: 'lectures.tooMany' }} />)
    expect(screen.getByText(texts.tooMany)).toBeTruthy()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})
