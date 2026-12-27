// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPracticeAction } from '@/app/actions/practice-exams'
import { NewPractice } from '@/components/practice/NewPractice'
import { messages } from '@/lib/i18n'

const push = vi.fn()
const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }), unstable_rethrow: () => {} }))
vi.mock('@/app/actions/practice-exams', () => ({ createPracticeAction: vi.fn() }))

const t = messages.practice
const action = vi.mocked(createPracticeAction)
/** The question to the site before a refresh */
const probe = vi.fn()
beforeEach(() => {
  vi.clearAllMocks()
  probe.mockResolvedValue({ ok: true })
  vi.stubGlobal('fetch', probe)
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

const open = () => {
  render(<NewPractice subjectId="s" subject="الفقه" />)
  fireEvent.click(screen.getByRole('button', { name: `${t.action.new}: الفقه` }))
}
const confirm = () => fireEvent.click(screen.getByRole('button', { name: t.action.create }))
const sent = (call: number) => action.mock.calls[call][0] as { id: string; count: string; ends: string | null }

it('has 10 filled in, asks both questions one after the other, and opens the new practice exam', async () => {
  action
    .mockResolvedValueOnce({ success: true, data: { ask: 'FEWER', count: 7 } })
    .mockResolvedValueOnce({ success: true, data: { ask: 'UNFINISHED', unfinishedId: 'old' } })
    .mockResolvedValueOnce({ success: true, data: { id: 'new' } })
  open()
  expect((screen.getByLabelText(messages.practiceNew.count) as HTMLInputElement).value).toBe('10')
  confirm()
  await screen.findByText('المتاح الآن 7 أسئلة فقط. هل تريد إنشاء اختبار بهذا العدد؟')
  await waitFor(() => expect(screen.queryByRole('button', { name: t.action.create })?.getAttribute('aria-busy')).toBeNull())
  confirm()
  await screen.findByText(t.unfinished)
  await waitFor(() => expect(screen.queryByRole('button', { name: t.action.create })?.getAttribute('aria-busy')).toBeNull())
  confirm()
  await waitFor(() => expect(push).toHaveBeenCalledWith('/student/practice/new'))
  expect([sent(0), sent(1), sent(2)].map(({ count, ends }) => [count, ends])).toEqual([['10', null], ['7', null], ['7', 'old']])
  expect(new Set([sent(0).id, sent(1).id, sent(2).id]).size).toBe(1)
})

it('creates nothing on "back"', async () => {
  action.mockResolvedValueOnce({ success: true, data: { ask: 'FEWER', count: 7 } })
  open()
  confirm()
  await screen.findByText(/المتاح الآن 7/)
  await waitFor(() => expect(screen.getByRole('button', { name: messages.ui.cancel }).hasAttribute('disabled')).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: messages.ui.cancel }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(action).toHaveBeenCalledTimes(1)
})

it('shows the texts of the server with their values, and the wrong number at its field', async () => {
  action.mockResolvedValueOnce({ success: false, error: 'practice.countInvalid', field: 'count' })
  open()
  fireEvent.change(screen.getByLabelText(messages.practiceNew.count), { target: { value: '٤' } })
  confirm()
  await screen.findByText(t.countInvalid)
  expect(screen.getByLabelText(messages.practiceNew.count).getAttribute('aria-invalid')).toBe('true')
  expect(sent(0).count).toBe('٤')

  action.mockResolvedValueOnce({ success: false, error: 'practice.dayLimit', params: { count: '50' } })
  await waitFor(() => expect(screen.getByRole('button', { name: t.action.create }).getAttribute('aria-busy')).toBeNull())
  confirm()
  await screen.findByText(/الحد اليومي: 50 /)
  await waitFor(() => expect(screen.getByRole('button', { name: messages.ui.cancel }).hasAttribute('disabled')).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: messages.ui.cancel }))
  await waitFor(() => expect(refresh).toHaveBeenCalled())
})

it('does not load the page again after a lost connection while the site does not answer', async () => {
  probe.mockRejectedValue(new TypeError('Failed to fetch'))
  action.mockRejectedValueOnce(new Error('offline'))
  open()
  confirm()
  await screen.findByText(messages.questionBank.connectionLost)
  await waitFor(() => expect(screen.getByRole('button', { name: messages.ui.cancel }).hasAttribute('disabled')).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: messages.ui.cancel }))
  await waitFor(() => expect(probe).toHaveBeenCalled())
  expect(refresh).not.toHaveBeenCalled()
})
