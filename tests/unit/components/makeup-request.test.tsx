// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MakeupRequest } from '@/components/exams/MakeupRequest'
import { messages } from '@/lib/i18n'
import { formatDateTime } from '@/lib/i18n/format'

const send = vi.hoisted(() => vi.fn())
vi.mock('@/app/actions/makeup-request', () => ({ requestMakeupAction: send }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

const texts = messages.makeups
const button = (name: string) => screen.getByRole('button', { name })
const reason = () => screen.getByRole('textbox') as HTMLTextAreaElement

function ask(value: string) {
  render(<MakeupRequest examId="exam" request={null} />)
  fireEvent.click(button(texts.action.request))
  fireEvent.change(reason(), { target: { value } })
  fireEvent.click(button(messages.makeupRequestNew.send))
}

describe('MakeupRequest', () => {
  it('sends the reason and says that the request was sent', async () => {
    send.mockResolvedValue({ success: true, data: null })
    ask('سفر')
    await screen.findByText(texts.sent)
    // The schema of the action refuses every other field
    expect(send.mock.calls).toEqual([[{ examId: 'exam', reason: 'سفر' }]])
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    ['makeups.tooLate', texts.tooLate, undefined],
    ['makeups.alreadySent', texts.alreadySent, undefined],
    ['auth.actionForbidden', messages.auth.actionForbidden, undefined],
    ['academics.reasonRequired', messages.academics.reasonRequired, 'reason'],
    ['questionBank.tooLong', messages.questionBank.tooLong, 'reason'],
  ])('shows %s and keeps the reason', async (error, text, field) => {
    send.mockResolvedValue({ success: false, error, field })
    ask('سفر')
    await screen.findByText(text)
    expect(reason().value).toBe('سفر')
    expect(reason().getAttribute('aria-invalid')).toBe(field ? 'true' : null)
  })

  it('keeps the reason without a connection', async () => {
    send.mockRejectedValue(new Error('offline'))
    ask('سفر')
    await screen.findByText(messages.questionBank.connectionLost)
    await waitFor(() => expect(reason().value).toBe('سفر'))
  })

  const times = { startsAt: new Date('2026-12-28T07:00:00Z'), endsAt: new Date('2026-12-29T07:00:00Z') }
  const text = (request: Parameters<typeof MakeupRequest>[0]['request']) =>
    render(<MakeupRequest examId="exam" request={request} />).container.textContent

  it('shows the three states, and only the state once a request exists', () => {
    expect(text({ state: 'WAITING' })).toContain(texts.state.WAITING)
    const accepted = text({ state: 'ACCEPTED', ...times })
    expect(accepted).toContain(texts.state.ACCEPTED)
    expect(accepted).toContain(formatDateTime(times.startsAt))
    expect(accepted).toContain(formatDateTime(times.endsAt))
    const rejected = text({ state: 'REJECTED', note: 'ملاحظة الاختبار' })
    expect(rejected).toContain(texts.state.REJECTED)
    expect(rejected).toContain('ملاحظة الاختبار')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says that a makeup exam was taken back, without its times', () => {
    const shown = text({ state: 'WITHDRAWN', ...times })
    expect(shown).toBe(messages.examsNew.withdrawn)
  })
})
