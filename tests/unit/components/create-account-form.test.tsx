// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccount } from '@/app/actions/account-management'
import { CreateAccountForm } from '@/components/accounts/CreateAccountForm'
import type { WarningGroup } from '@/lib/academics'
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
  // jsdom has no dialogs
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  vi.mocked(createAccount).mockReset()
  render(<CreateAccountForm />)
})
afterEach(cleanup)

describe('the create account form', () => {
  it('offers teacher, student and, last, admin, with no role chosen at the start', () => {
    const options = screen.getAllByRole('option').map((option) => [option.getAttribute('value'), option.textContent])
    expect(options).toEqual([
      ['', texts.create.chooseRole],
      ['TEACHER', messages.roles.TEACHER],
      ['STUDENT', messages.roles.STUDENT],
      ['ADMIN', messages.roles.ADMIN],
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

  it('shows the warnings in one dialog, and sends the same values again with the confirmation', async () => {
    const groups = [{
      student: null, fingerprint: 'f'.repeat(64),
      warnings: [{ code: 'W57' as const, params: {} }, { code: 'W58' as const, params: {} }],
    }]
    vi.mocked(createAccount).mockImplementation(async () => ({ success: false, warnings: groups }))
    const typed = ['مريم أحمد', '+٩٦٢ 79 123 4567', 'kb 7654321', 'STUDENT']
    fill(typed)
    fireEvent.click(button(texts.create.title))
    const dialog = await screen.findByRole('dialog')
    for (const text of [messages.warning.W57, messages.warning.W58, texts.savedPhone]) expect(dialog.textContent).toContain(text)
    // The phone number as the person must type it at the login. Never the ID number
    expect(dialog.textContent).toContain('+962791234567')
    expect(dialog.textContent).not.toMatch(/7654321/)

    fireEvent.click(button(messages.ui.cancel))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(createAccount).toHaveBeenCalledOnce()
    expect(values()).toEqual(typed)

    fireEvent.click(button(texts.create.title))
    await screen.findByRole('dialog')
    vi.mocked(createAccount).mockResolvedValue({ success: true, data: { fullName: typed[0] } })
    fireEvent.click(button(messages.warning.continue))
    await screen.findByText(`${texts.create.done} ${typed[0]}`)
    const forms = vi.mocked(createAccount).mock.calls.map(([, form]) => form)
    const [fullName, phoneNumber, idNumber, role] = typed
    expect(forms.map((form) => form.getAll('confirmed'))).toEqual([[], [], [groups[0].fingerprint]])
    expect(Object.fromEntries(forms[2])).toEqual({ fullName, phoneNumber, idNumber, role, confirmed: groups[0].fingerprint })
  })

  it('says what an admin can do, together with the other warnings, and the button names the action', async () => {
    const groups: WarningGroup[] = [{
      student: null, fingerprint: 'e'.repeat(64),
      warnings: [{ code: 'W59', params: { name: GOOD[0] } }, { code: 'W57', params: {} }],
    }]
    vi.mocked(createAccount).mockResolvedValue({ success: false, warnings: groups })
    const typed = [GOOD[0], '+962791234567', GOOD[2], 'ADMIN']
    fill(typed)
    fireEvent.click(button(texts.create.title))
    const dialog = await screen.findByRole('dialog')
    for (const text of [`سيكون حساب «${GOOD[0]}» حساب مدير`, messages.warning.W57, '+962791234567']) expect(dialog.textContent).toContain(text)
    expect(screen.queryByRole('button', { name: messages.warning.continue })).toBeNull()
    // Going back is the choice of a quick Enter
    expect(document.activeElement).toBe(button(messages.ui.cancel))

    vi.mocked(createAccount).mockResolvedValue({ success: true, data: { fullName: GOOD[0] } })
    fireEvent.click(button(texts.create.admin))
    await screen.findByText(`${texts.create.done} ${GOOD[0]}`)
    const forms = vi.mocked(createAccount).mock.calls.map(([, form]) => form)
    expect(forms.map((form) => [form.get('role'), form.getAll('confirmed')])).toEqual([['ADMIN', []], ['ADMIN', [groups[0].fingerprint]]])
  })

  it('says in place of the form that the user can log in, without the numbers, and then gives an empty form', async () => {
    vi.mocked(createAccount).mockResolvedValue({ success: true, data: { fullName: GOOD[0] } })
    const address = window.location.href
    fill()
    fireEvent.click(button(texts.create.title))
    await screen.findByText(`${texts.create.done} ${GOOD[0]}`)
    expect(screen.getByText('يستطيع صاحب الحساب الدخول الآن برقم الهاتف ورقم الهوية.')).toBeTruthy()
    // The focus moves to the message, so a screen reader reads it
    expect(document.activeElement!.textContent).toContain(texts.create.canLogIn)
    expect(document.querySelector('form')).toBeNull()
    for (const number of [GOOD[1], GOOD[2], GOOD[2].slice(-4)]) expect(document.body.innerHTML).not.toContain(number)
    expect(window.location.href).toBe(address)

    fireEvent.click(button(texts.create.another))
    expect(values()).toEqual(['', '', '', ''])
  })
})
