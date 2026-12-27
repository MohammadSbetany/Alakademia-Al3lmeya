// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestMakeupAction } from '@/app/actions/makeup-request'
import { MakeupRequest } from '@/components/exams/MakeupRequest'
import { formatDateTime, getMessage, messages, type MessageKey } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
vi.mock('@/app/actions/makeup-request', () => ({ requestMakeupAction: vi.fn() }))
const send = vi.mocked(requestMakeupAction)
beforeEach(() => { send.mockReset() })
afterEach(cleanup)

const texts = messages.makeups
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
const reason = () => screen.getByRole<HTMLTextAreaElement>('textbox')
async function sendReason(text: string) {
  render(<MakeupRequest examId="exam" request={null} open />)
  await press(texts.action.request)
  fireEvent.change(reason(), { target: { value: text } })
  await press(messages.examTakingNew.sendRequest)
}

describe('the request of a makeup exam', () => {
  it('is sent with its reason', async () => {
    send.mockResolvedValue({ success: true, data: null })
    await sendReason('Ill')
    expect(send.mock.calls).toEqual([[{ examId: 'exam', reason: 'Ill' }]])
    expect(screen.getByRole('status').textContent).toBe(texts.sent)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each<[MessageKey, string?]>([
    ['academics.reasonRequired', 'reason'], ['questionBank.tooLong', 'reason'], ['makeups.tooLate'], ['makeups.alreadySent'],
  ])('shows the refusal %s and keeps the reason', async (error, field) => {
    send.mockResolvedValue({ success: false, error, field })
    await sendReason('Ill')
    expect(screen.getByRole('alert').textContent).toBe(getMessage(error))
    expect(reason().getAttribute('aria-invalid')).toBe(field ? 'true' : null)
    expect(reason().value).toBe('Ill')
  })

  it('keeps the reason without a connection', async () => {
    send.mockRejectedValue(new TypeError('Failed to fetch'))
    await sendReason('Ill')
    expect(screen.getByRole('alert').textContent).toBe(messages.questionBank.connectionLost)
    expect(reason().value).toBe('Ill')
  })

  it('shows its state, and nothing when it is too late for one', () => {
    const dates = { startsAt: new Date('2026-12-28T07:00:00Z'), endsAt: new Date('2026-12-28T09:00:00Z') }
    const text = (request: Parameters<typeof MakeupRequest>[0]['request']) => {
      cleanup()
      return render(<MakeupRequest examId="exam" request={request} open={false} />).container.textContent!
    }
    expect(text({ state: 'WAITING' })).toContain(texts.state.WAITING)
    const accepted = text({ state: 'ACCEPTED', ...dates })
    for (const part of [texts.state.ACCEPTED, formatDateTime(dates.startsAt), formatDateTime(dates.endsAt)]) expect(accepted).toContain(part)
    expect(text({ state: 'REJECTED', note: 'Come to me' })).toContain('Come to me')
    expect(text({ state: 'REJECTED', note: null })).toContain(texts.state.REJECTED)
    const withdrawn = text({ state: 'WITHDRAWN', ...dates })
    expect(withdrawn).toContain(messages.examsNew.withdrawn)
    expect(withdrawn).not.toContain(texts.state.ACCEPTED)
    expect(text(null)).toBe('')
  })
})
