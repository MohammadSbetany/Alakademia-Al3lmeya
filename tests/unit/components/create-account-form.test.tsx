// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccount } from '@/app/actions/account-management'
import { CreateAccountForm } from '@/components/accounts/CreateAccountForm'
import { getMessage, messages } from '@/lib/i18n'

vi.mock('@/app/actions/account-management', () => ({ createAccount: vi.fn() }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const texts = messages.accounts
const LABELS = [texts.fullName, messages.fields.phoneNumber, messages.fields.idNumber, texts.role]
const GOOD = ['مريم أحمد', '0599123456', '012345678', 'TEACHER']

const field = (label: string) => screen.getByLabelText(`${label} (${messages.ui.required})`) as HTMLInputElement
const values = () => LABELS.map((label) => field(label).value)
const alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent)
const button = (name: string) => screen.getByRole('button', { name })
function fill(typed = GOOD) {
  LABELS.forEach((label, i) => fireEvent.change(field(label), { target: { value: typed[i] } }))
}

beforeEach(() => {
  vi.mocked(createAccount).mockReset()
  render(<CreateAccountForm />)
})
afterEach(cleanup)

describe('the create account form', () => {
  it('offers only teacher and student, with no role chosen at the start', () => {
    const options = screen.getAllByRole('option').map((option) => [option.getAttribute('value'), option.textContent])
    expect(options).toEqual([
      ['', texts.create.chooseRole],
      ['TEACHER', messages.roles.TEACHER],
      ['STUDENT', messages.roles.STUDENT],
    ])
    expect(values()).toEqual(['', '', '', ''])
  })

  it('shows every mistake at its field, and sends nothing', () => {
    const typed = ['', '123', '12', '']
    fill(typed)
    fireEvent.click(button(texts.create.title))
    const { nameInvalid, phoneInvalid, idNumberInvalid, roleInvalid } = messages.account
    expect(alerts()).toEqual([nameInvalid, phoneInvalid, idNumberInvalid, roleInvalid])
    expect(document.activeElement).toBe(field(texts.fullName))
    expect(values()).toEqual(typed)
    expect(createAccount).not.toHaveBeenCalled()
  })

  it('keeps everything that was typed after an error from the server', async () => {
    vi.mocked(createAccount).mockResolvedValue({ success: false, error: 'account.idNumberTaken', field: 'idNumber' })
    fill()
    fireEvent.click(button(texts.create.title))
    await waitFor(() => expect(alerts()).toEqual([getMessage('account.idNumberTaken')]))
    await waitFor(() => expect(values()).toEqual(GOOD))
    expect(document.activeElement).toBe(field(messages.fields.idNumber))
  })

  it('keeps everything that was typed when the connection is lost', async () => {
    vi.mocked(createAccount).mockRejectedValue(new TypeError('Failed to fetch'))
    fill()
    fireEvent.click(button(texts.create.title))
    await waitFor(() => expect(alerts()).toEqual([messages.auth.busy]))
    await waitFor(() => expect(values()).toEqual(GOOD))
  })

  it('shows the code once in place of the form, left to right, and then an empty form', async () => {
    vi.mocked(createAccount).mockResolvedValue({ success: true, data: { fullName: GOOD[0], code: '012345' } })
    const address = window.location.href
    fill()
    fireEvent.click(button(texts.create.title))
    const code = await screen.findByText('012345')
    expect(code.outerHTML).toMatch(/^<bdi dir="ltr"/)
    expect(code.parentElement!.textContent).toBe('رمز التفعيل (صالح لمدة 7 أيام): 012345')
    expect(document.activeElement!.textContent).toContain('012345')
    expect(document.querySelector('form')).toBeNull()
    expect(window.location.href).toBe(address)

    fireEvent.click(button(texts.create.another))
    expect(values()).toEqual(['', '', '', ''])
    expect(document.body.textContent).not.toContain('012345')
  })
})
