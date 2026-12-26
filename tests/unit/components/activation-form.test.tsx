// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activateAccount } from '@/app/actions/auth'
import { ActivationForm } from '@/components/auth/ActivationForm'
import type { AuthError } from '@/lib/auth/form-rules'
import { getMessage, messages } from '@/lib/i18n'

vi.mock('@/app/actions/auth', () => ({ activateAccount: vi.fn() }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const { fields } = messages
const LABELS = [fields.phoneNumber, fields.idNumber, fields.code, fields.newPassword, fields.passwordConfirmation]
const GOOD = ['0599123456', '012345678', '012345', 'long password', 'long password']

const input = (label: string) =>
  screen.getByLabelText(`${label} (${messages.ui.required})`) as HTMLInputElement
const values = () => LABELS.map((label) => input(label).value)
const alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent)
const describedBy = (label: string) => document.getElementById(`${input(label).id}-error`)?.textContent

function fill(typed = GOOD) {
  LABELS.forEach((label, i) => fireEvent.change(input(label), { target: { value: typed[i] } }))
}
const submit = () => fireEvent.click(screen.getByRole('button', { name: messages.activate.submit }))

beforeEach(() => {
  vi.mocked(activateAccount).mockReset()
  render(<ActivationForm />)
})

afterEach(cleanup)

describe('the activation form', () => {
  it('has five fields with labels, in the right order', () => {
    expect(values()).toEqual(['', '', '', '', ''])
    const names = [...document.querySelectorAll('input')].map(({ name }) => name)
    expect(names).toEqual(['phoneNumber', 'idNumber', 'code', 'password', 'passwordConfirmation'])
    expect(LABELS.slice(3).map((label) => input(label).type)).toEqual(['password', 'password'])
    expect(alerts()).toEqual([])
  })

  it('sends what was typed', async () => {
    fill()
    submit()
    await waitFor(() => expect(activateAccount).toHaveBeenCalledOnce())
    const [previous, form] = vi.mocked(activateAccount).mock.calls[0]
    expect(previous).toBeNull()
    expect(Object.fromEntries(form)).toEqual({
      phoneNumber: GOOD[0],
      idNumber: GOOD[1],
      code: GOOD[2],
      password: GOOD[3],
      passwordConfirmation: GOOD[4],
    })
  })

  it('shows every mistake at its field, keeps what was typed, and sends nothing', () => {
    const typed = ['123', '12', '12345', 'short', 'other']
    fill(typed)
    submit()
    expect(LABELS.map(describedBy)).toEqual([
      messages.account.phoneInvalid,
      messages.account.idNumberInvalid,
      messages.activation.codeInvalid,
      messages.activation.passwordTooShort,
      undefined,
    ])
    expect(document.activeElement).toBe(input(fields.phoneNumber))
    expect(values()).toEqual(typed)

    fill(['0599123456', '٠١٢٣٤٥٦٧٨', '٠١٢٣٤٥', 'long password', 'another password'])
    submit()
    expect(alerts()).toEqual([messages.activation.passwordMismatch])
    expect(document.activeElement).toBe(input(fields.passwordConfirmation))
    expect(activateAccount).not.toHaveBeenCalled()
  })

  it.each([
    ['activation.codeInvalid', 'code', fields.code],
    ['account.phoneInvalid', 'phoneNumber', fields.phoneNumber],
    ['activation.passwordTooLong', 'password', fields.newPassword],
  ] as const)('shows %s from the server at its field, and empties the passwords and the code', async (error, field, label) => {
    vi.mocked(activateAccount).mockResolvedValue({ success: false, error, field } satisfies AuthError)
    fill()
    submit()
    await waitFor(() => expect(describedBy(label)).toBe(getMessage(error)))
    expect(alerts()).toEqual([getMessage(error)])
    // React shows the error first, and moves the focus a moment later
    await waitFor(() => expect(document.activeElement).toBe(input(label)))
    await waitFor(() => expect(values()).toEqual([GOOD[0], GOOD[1], '', '', '']))
  })

  it.each(['auth.rateLimited', 'auth.busy', 'activation.accountInactive'] as const)(
    'shows %s above the button, not at a field',
    async (error) => {
      vi.mocked(activateAccount).mockResolvedValue({ success: false, error })
      fill()
      submit()
      await waitFor(() => expect(alerts()).toEqual([getMessage(error)]))
      expect(document.querySelector('[aria-invalid]')).toBeNull()
    }
  )

  it('removes an old answer when the form is sent again', async () => {
    vi.mocked(activateAccount).mockResolvedValueOnce({ success: false, error: 'auth.busy' })
    fill()
    submit()
    await waitFor(() => expect(alerts()).toEqual([messages.auth.busy]))

    fill([...GOOD.slice(0, 4), 'other'])
    submit()
    expect(alerts()).toEqual([messages.activation.passwordMismatch])

    let answer = (_: AuthError) => {}
    vi.mocked(activateAccount).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    fill()
    submit()
    await waitFor(() => expect(activateAccount).toHaveBeenCalledTimes(2))
    expect(alerts()).toEqual([])
    answer({ success: false, error: 'auth.busy' })
    await waitFor(() => expect(alerts()).toEqual([messages.auth.busy]))
  })
})
