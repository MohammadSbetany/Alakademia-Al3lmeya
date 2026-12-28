// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordRecitationAction } from '@/app/actions/recitations'
import { RecitationForm } from '@/components/academics/RecitationForm'
import { messages } from '@/lib/i18n'

vi.mock('@/app/actions/recitations', () => ({ recordRecitationAction: vi.fn() }))

const texts = messages.academics
const action = vi.mocked(recordRecitationAction)

beforeEach(() => void action.mockReset())
afterEach(cleanup)

const show = (closed?: boolean) => render(<RecitationForm studentId="s1" today="2026-12-01" closed={closed} />)
const send = () => fireEvent.click(screen.getByRole('button', { name: texts.pages.recordRecitation }))
const choose = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const sent = (call: number) => action.mock.calls[call][0] as { id: string }

describe('the recitation form', () => {
  it('starts without a result and with today, and sends nothing without a result', () => {
    show()
    expect(screen.getAllByRole<HTMLInputElement>('radio').map((radio) => radio.checked)).toEqual([false, false])
    expect(screen.getByLabelText<HTMLInputElement>(texts.pages.recitationDate).value).toBe('2026-12-01')
    send()
    const group = screen.getByRole('radiogroup', { name: texts.pages.recitationResult })
    expect(group.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent).toBe(texts.recitationResultRequired)
    expect(document.activeElement).toBe(screen.getAllByRole('radio')[0])
    expect(action).not.toHaveBeenCalled()
  })

  it('keeps the ID of an entry until it is saved, then makes a new one', async () => {
    action
      .mockResolvedValueOnce({ success: false, error: 'auth.busy' })
      .mockResolvedValue({ success: true, data: null })
    show()
    choose(texts.recitation.NOT_PASSED)
    send()
    await screen.findByRole('alert')
    send()
    await screen.findByText(texts.new.saved)
    expect(sent(1).id).toBe(sent(0).id)
    // Exactly these: the schema of the action refuses any other field
    expect(sent(0)).toStrictEqual({ id: sent(0).id, studentId: 's1', result: 'NOT_PASSED', recitedOn: '2026-12-01' })
    choose(texts.recitation.PASSED)
    send()
    await waitFor(() => expect(action).toHaveBeenCalledTimes(3))
    expect(sent(2).id).not.toBe(sent(0).id)
  })

  it('has no fields when nothing more may be recorded', () => {
    show(true)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
