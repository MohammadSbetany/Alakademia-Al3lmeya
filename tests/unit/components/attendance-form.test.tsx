// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AttendanceForm, type FormRow } from '@/components/lectures/AttendanceForm'
import { LectureActions } from '@/components/lectures/LectureActions'
import { fillText, messages } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const refresh = vi.fn()
vi.mock('@/app/actions/lectures', () => ({ closeLecturesAction: vi.fn(), restoreLectureAction: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), unstable_rethrow: vi.fn() }))

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  fetchMock.mockReset()
  refresh.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const texts = messages.lectures
const lecture = { id: 'l', day: '2030-10-10', start: '10:00', end: '11:00' }
const row = (id: string, name: string, more: Partial<FormRow> = {}): FormRow =>
  ({ id, name, className: 'صف أ', status: null, ...more })
const forty = Array.from({ length: 40 }, (_, i) => row(`s${i}`, `طالب ${String(i).padStart(2, '0')}`))

const button = (status: 'PRESENT' | 'LATE' | 'ABSENT', name: string) =>
  screen.getByRole('button', { name: `${texts.status[status]}: ${name}` })
const rest = () => screen.getByRole('button', { name: texts.action.restPresent })
const saveButton = () => screen.getByRole('button', { name: texts.action.save })
const totals = (present: number, late: number, absent: number, notRecorded: number) =>
  screen.getByText(fillText(texts.totals, { present, late, absent, notRecorded }))
const sent = (call = 0) => JSON.parse(fetchMock.mock.calls[call][1]!.body as string)
const answer = (data: unknown) => fetchMock.mockImplementationOnce(async () => Response.json(data))
const save = () => act(async () => { fireEvent.click(saveButton()) })

describe('the recording form', () => {
  it('records 40 students with 3 absent in 5 taps', async () => {
    render(<AttendanceForm lecture={lecture} rows={forty} />)
    const values: Record<string, string> = Object.fromEntries(forty.map((r) => [r.id, 'PRESENT']))
    for (const id of ['s3', 's7', 's11']) values[id] = 'ABSENT'
    answer({ success: true, data: { saved: true, notInList: 0, values } })

    for (const name of ['طالب 03', 'طالب 07', 'طالب 11']) fireEvent.click(button('ABSENT', name)) // 3 taps
    fireEvent.click(rest()) // 4
    totals(37, 0, 3, 0)
    await save() // 5

    expect(sent().choices).toHaveLength(40)
    expect(sent().lecture).toEqual({ day: '2030-10-10', start: '10:00', end: '11:00' })
    expect(screen.getByText(texts.saved)).toBeTruthy()
    expect(screen.queryByText(fillText(texts.stillMissing, { count: 0 }))).toBeNull()
    expect(refresh, 'the state above the form').toHaveBeenCalledOnce()
  })

  it('records a student who came late, and "the rest are present" leaves this student as it is', async () => {
    render(<AttendanceForm lecture={lecture} rows={[row('a', 'أحمد'), row('b', 'بلال'), row('c', 'جمال')]} />)
    fireEvent.click(button('ABSENT', 'أحمد'))
    fireEvent.click(button('LATE', 'أحمد')) // One status only
    expect(['PRESENT', 'LATE', 'ABSENT'].map((s) => button(s as 'LATE', 'أحمد').getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false'])
    fireEvent.click(button('ABSENT', 'بلال'))
    fireEvent.click(rest())
    totals(1, 1, 1, 0)
    const values = { a: 'LATE', b: 'ABSENT', c: 'PRESENT' }
    answer({ success: true, data: { saved: true, notInList: 0, values } })
    await save()
    expect(sent().choices).toEqual(Object.entries(values).map(([id, value]) => ({ id, value, seen: [null] })))
    expect(screen.getAllByRole('listitem')[0].textContent).toContain(`صف أ · ${texts.status.LATE}`)
  })

  it('clears a status with a second tap, and keeps choices through search and class filter', () => {
    render(<AttendanceForm lecture={lecture} rows={[row('a', 'أحمد'), row('b', 'بلال', { className: 'صف ب' })]} />)
    fireEvent.click(button('PRESENT', 'أحمد'))
    expect(button('PRESENT', 'أحمد').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button('PRESENT', 'أحمد'))
    expect(button('PRESENT', 'أحمد').getAttribute('aria-pressed')).toBe('false')
    totals(0, 0, 0, 2)

    fireEvent.click(button('ABSENT', 'أحمد'))
    fireEvent.change(screen.getByLabelText(texts.new.search), { target: { value: 'بلا' } })
    expect(screen.queryByText('أحمد')).toBeNull()
    fireEvent.click(rest()) // only the shown ones
    fireEvent.change(screen.getByLabelText(texts.new.search), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(texts.new.classLabel), { target: { value: 'صف أ' } })
    expect(screen.queryByText('بلال')).toBeNull()
    expect(button('ABSENT', 'أحمد').getAttribute('aria-pressed')).toBe('true')
    totals(1, 0, 1, 0) // of all students, also the hidden ones
    expect(screen.getByRole('listitem').textContent).toContain(`صف أ · ${texts.status.ABSENT}`)
  })

  it('tells how many have no status and how many were not saved', async () => {
    render(<AttendanceForm lecture={lecture} rows={[row('a', 'أحمد'), row('b', 'بلال')]} />)
    fireEvent.click(button('PRESENT', 'أحمد'))
    answer({ success: true, data: { saved: true, notInList: 2, values: { a: 'PRESENT', b: null } } })
    await save()
    expect(screen.getByText(fillText(texts.stillMissing, { count: 1 }))).toBeTruthy()
    expect(screen.getByText(fillText(texts.notInList, { count: 2 }))).toBeTruthy()
  })

  it('names the students of a conflict, and keeps the choices after "day ended"', async () => {
    render(<AttendanceForm lecture={lecture} rows={[row('a', 'أحمد')]} />)
    fireEvent.click(button('PRESENT', 'أحمد'))
    answer({ success: true, data: { saved: false, conflicts: [{ id: 'a', value: 'ABSENT' }] } })
    await save()
    expect(screen.getByText(texts.conflict)).toBeTruthy()
    expect(screen.getByText(`أحمد: ${texts.status.ABSENT}`)).toBeTruthy()

    answer({ success: false, error: 'lectures.dayEnded' })
    await save()
    expect(screen.getByText(texts.dayEnded)).toBeTruthy()
    expect(button('PRESENT', 'أحمد').getAttribute('aria-pressed')).toBe('true')
    expect(sent(1).choices).toEqual([{ id: 'a', value: 'PRESENT', seen: ['ABSENT'] }])
  })

  it('shows the text of an empty list', () => {
    render(<AttendanceForm lecture={lecture} rows={[]} />)
    expect(screen.getByText(texts.noStudents)).toBeTruthy()
    expect(screen.queryByRole('button', { name: texts.action.save })).toBeNull()
  })

  it('has no <form>, so searching never asks before leaving', () => {
    const { container } = render(<AttendanceForm lecture={lecture} rows={forty} />)
    expect(container.querySelector('form')).toBeNull()
  })
})

describe('the second list of admin', () => {
  const rows = [row('a', 'أحمد', { other: false }), row('o', 'عمر', { other: true })]
  const second = () => screen.getByRole('heading', { name: texts.others }).closest('section')!

  it('moves a saved student up, and down again when cleared', async () => {
    render(<AttendanceForm lecture={lecture} rows={rows} />)
    expect(within(second()).getByText('عمر')).toBeTruthy()
    totals(0, 0, 0, 1) // the other student does not count without a status

    fireEvent.click(rest()) // never marks the others
    expect(button('PRESENT', 'عمر').getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(button('PRESENT', 'عمر'))
    answer({ success: true, data: { saved: true, notInList: 0, values: { a: 'PRESENT', o: 'PRESENT' } } })
    await save()
    expect(screen.queryByRole('heading', { name: texts.others })).toBeNull()
    totals(2, 0, 0, 0)
    expect(refresh).toHaveBeenCalledOnce()

    fireEvent.click(button('PRESENT', 'عمر'))
    answer({ success: true, data: { saved: true, notInList: 0, values: { a: 'PRESENT', o: null } } })
    await save()
    expect(within(second()).getByText('عمر')).toBeTruthy()
  })

  it('lets admin take a student out of the warning W26', async () => {
    render(<AttendanceForm lecture={lecture} rows={rows} />)
    fireEvent.click(button('PRESENT', 'أحمد'))
    fireEvent.click(button('PRESENT', 'عمر'))
    answer({
      success: false,
      warnings: [{ student: { id: 'o', name: 'عمر' }, warnings: [{ code: 'W26', params: {} }], fingerprint: 'f'.repeat(64) }],
    })
    await save()
    const dialog = screen.getByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(messages.warning.W26)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: `${messages.academics.new.takeOut}: عمر`, hidden: true }))
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()

    answer({ success: true, data: { saved: true, notInList: 0, values: { a: 'PRESENT' } } })
    await save()
    expect(sent(1).choices).toEqual([{ id: 'a', value: 'PRESENT', seen: [null] }])
  })

  it('takes new rows after a reload', () => {
    const page = render(<AttendanceForm lecture={lecture} rows={rows} />)
    fireEvent.click(button('PRESENT', 'أحمد'))
    page.rerender(<AttendanceForm lecture={lecture} rows={[...rows, row('n', 'نادر')]} />)
    expect(button('PRESENT', 'أحمد').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button('ABSENT', 'نادر'))
    totals(1, 0, 1, 0)
  })
})

describe('the buttons of the lecture beside the form', () => {
  it('ask before unsaved choices are lost', () => {
    const ask = vi.fn(() => false)
    vi.stubGlobal('confirm', ask)
    render(
      <>
        <LectureActions lecture={{ ...lecture, status: 'SCHEDULED' }} />
        <AttendanceForm lecture={lecture} rows={[row('a', 'أحمد')]} />
      </>
    )
    const cancel = () => fireEvent.click(screen.getByRole('button', { name: texts.action.cancel }))
    const asked = () => screen.queryByRole('dialog', { hidden: true })

    cancel() // Nothing chosen yet
    expect(ask).not.toHaveBeenCalled()
    fireEvent.click(within(asked()!).getByRole('button', { name: messages.ui.cancel, hidden: true }))
    fireEvent.click(button('PRESENT', 'أحمد'))
    cancel()
    expect(ask).toHaveBeenCalledWith(texts.new.dropChoices)
    expect(asked()).toBeNull()
    ask.mockReturnValue(true)
    cancel()
    expect(asked()).toBeTruthy()
  })
})
