// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { GiveMakeups, MakeupActions } from '@/components/exams/MakeupForm'
import { RequestCard, type ShownRequest } from '@/components/exams/RequestCard'
import type { MakeupStudent } from '@/lib/exams'
import { fillText, messages } from '@/lib/i18n'

const actions = vi.hoisted(() => ({ give: vi.fn(), change: vi.fn(), withdraw: vi.fn(), reject: vi.fn() }))
vi.mock('@/app/actions/makeups', () => ({
  giveMakeupsAction: actions.give, changeMakeupAction: actions.change, withdrawMakeupAction: actions.withdraw,
  rejectRequestAction: actions.reject,
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

const labels = messages.examsNew
const OK = { success: true as const, data: null }
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const period = { start: { day: '2027-01-05', time: '09:00' }, end: { day: '2027-01-05', time: '11:00' } }
function fill() {
  set(`${labels.day}: ${labels.start}`, period.start.day)
  set(`${labels.time}: ${labels.start}`, period.start.time)
  set(`${labels.day}: ${labels.end}`, period.end.day)
  set(`${labels.time}: ${labels.end}`, period.end.time)
}

const student = (id: string, name: string, extra: Partial<MakeupStudent> = {}): MakeupStudent => ({
  id, name, className: 'صف', left: false, deactivated: false, waiting: false, idLast4: null, ...extra,
})
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: new RegExp(name) })

describe('giving makeup exams', () => {
  const open = () => {
    render(<GiveMakeups examId="e" students={[student('a', 'أحمد'), student('b', 'بلال'), student('c', 'جابر', { waiting: true })]} />)
    fireEvent.click(button(labels.action.give))
    fireEvent.click(box('أحمد'))
    fireEvent.click(box('بلال'))
    fill()
  }

  it('gives several students, warns for each, and lets one be taken out (11.3)', async () => {
    const group = (id: string, name: string) => ({
      student: { id, name }, warnings: [{ code: 'W33', params: {} }], fingerprint: id,
    })
    actions.give
      .mockResolvedValueOnce({ success: false, warnings: [group('a', 'أحمد'), group('b', 'بلال')] })
      .mockResolvedValueOnce({ success: true, data: { given: ['b'], refused: [] } })
    open()
    expect(box('جابر').disabled).toBe(true)
    fireEvent.click(button(labels.action.give))
    await screen.findByRole('dialog')
    fireEvent.click(button(`${messages.academics.new.takeOut}: أحمد`))
    fireEvent.click(button(messages.warning.continue))
    await screen.findByText(fillText(labels.given, { count: 1 }))
    expect(actions.give).toHaveBeenLastCalledWith({ examId: 'e', studentIds: ['b'], period, confirmed: ['b'] })
  })

  it('says that nothing was given after the last student was taken out', async () => {
    actions.give.mockResolvedValueOnce({
      success: false, warnings: [{ student: { id: 'a', name: 'أحمد' }, warnings: [{ code: 'W33', params: {} }], fingerprint: 'a' }],
    })
    open()
    fireEvent.click(box('بلال'))
    fireEvent.click(button(labels.action.give))
    fireEvent.click(await screen.findByRole('button', { name: `${messages.academics.new.takeOut}: أحمد` }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText(messages.warning.nothingSaved)).toBeDefined()
    expect(actions.give).toHaveBeenCalledOnce()
  })

  it('names the refused students, and keeps everything that was entered (11.2)', async () => {
    actions.give.mockResolvedValue({
      success: false, error: 'makeups.notEnrolled', refused: [{ id: 'a', error: 'makeups.notEnrolled' }],
    })
    open()
    fireEvent.click(button(labels.action.give))
    await screen.findByText(labels.refusedStudents)
    expect(screen.getByText('أحمد', { selector: 'li bdi' }).parentElement!.textContent).toContain(messages.makeups.notEnrolled)
    expect(box('أحمد').checked).toBe(true)
  })
})

it('puts the keyboard back at the button of a form that was closed', async () => {
  const students = [student('a', 'أحمد')]
  render(<><GiveMakeups examId="e" students={students} /><MakeupActions makeupId="m" name="أحمد" saved={period} /><RequestCard request={request} /></>)
  for (const name of [labels.action.give, `${labels.action.change}: أحمد`, `${labels.action.accept}: أحمد`, `${labels.action.reject}: أحمد`]) {
    fireEvent.click(button(name))
    fireEvent.click(button(messages.ui.cancel))
    await waitFor(() => expect(document.activeElement).toBe(button(name)))
  }
})

it('changes the dates with what the page showed, and withdraws after a confirmation (11.12)', async () => {
  actions.change.mockResolvedValue(OK)
  actions.withdraw.mockResolvedValue(OK)
  render(<MakeupActions makeupId="m" name="أحمد" saved={period} />)
  fireEvent.click(button(`${labels.action.change}: أحمد`))
  set(`${labels.time}: ${labels.end}`, '12:00')
  fireEvent.click(button(messages.ui.save))
  await waitFor(() => expect(screen.queryByRole('form')).toBeNull())
  expect(actions.change).toHaveBeenCalledWith({
    makeupId: 'm', seen: period, period: { ...period, end: { day: '2027-01-05', time: '12:00' } }, confirmed: [],
  })
  fireEvent.click(button(`${messages.makeups.action.withdraw}: أحمد`))
  expect(actions.withdraw).not.toHaveBeenCalled()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: messages.makeups.action.withdraw }))
  await waitFor(() => expect(actions.withdraw).toHaveBeenCalledWith({ makeupId: 'm', confirmed: [] }))
})

const request: ShownRequest = {
  id: 'r', examId: 'e', studentId: 'a', name: 'أحمد', className: 'صف', exam: null, reason: 'مرض', sentAt: 'أمس',
  started: false, decision: null, note: null, makeup: null,
}

describe('a request', () => {
  it('is accepted with dates (11.10)', async () => {
    actions.give.mockResolvedValue({ success: true, data: { given: ['a'], refused: [] } })
    render(<RequestCard request={request} />)
    fireEvent.click(button(`${labels.action.accept}: أحمد`))
    fill()
    fireEvent.click(button(labels.action.accept))
    await waitFor(() => expect(actions.give).toHaveBeenCalledWith({ examId: 'e', studentIds: ['a'], period, confirmed: [] }))
  })

  it('is rejected with a note, which stays after a lost connection', async () => {
    actions.reject.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(OK)
    render(<RequestCard request={request} />)
    fireEvent.click(button(`${labels.action.reject}: أحمد`))
    set(labels.note, 'لا')
    fireEvent.click(button(labels.action.reject))
    await screen.findByText(messages.questionBank.connectionLost)
    fireEvent.click(button(labels.action.reject))
    await waitFor(() => expect(actions.reject).toHaveBeenLastCalledWith({ requestId: 'r', note: 'لا' }))
  })

  it('has no buttons after the decision', () => {
    render(<RequestCard request={{ ...request, decision: 'REJECTED', note: 'ملاحظة' }} />)
    expect(screen.queryByRole('button')).toBeNull()
    screen.getByText('ملاحظة')
    screen.getByText(messages.makeups.state.REJECTED)
  })
})
