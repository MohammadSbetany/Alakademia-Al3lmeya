// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { editAccount } from '@/app/actions/account-management'
import { EditAccountForm } from '@/components/accounts/EditAccountForm'
import { messages } from '@/lib/i18n'

vi.mock('@/app/actions/account-management', () => ({ editAccount: vi.fn() }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const texts = messages.accounts
const account = { id: 'the-id', fullName: 'مريم أحمد', phoneNumber: '0599123456', maskedIdNumber: '****5678' }
const input = (name: string) => document.querySelector(`input[name="${name}"]`) as HTMLInputElement
const submit = () => fireEvent.click(screen.getByRole('button', { name: texts.edit.submit }))

beforeAll(() => {
  // jsdom has no dialogs
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

it('sends the changes, keeps them after an error, and empties the new ID number after saving', async () => {
  const { rerender } = render(<EditAccountForm account={account} />)
  expect(screen.getByText('****5678').getAttribute('dir')).toBe('ltr')
  expect(input('idNumber').value).toBe('')

  vi.mocked(editAccount).mockResolvedValueOnce({ success: false, error: 'account.idNumberTaken', field: 'idNumber' })
  fireEvent.change(input('fullName'), { target: { value: 'مريم خالد' } })
  fireEvent.change(input('idNumber'), { target: { value: '012345678' } })
  submit()
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(messages.account.idNumberTaken))
  await waitFor(() => expect(input('idNumber').value).toBe('012345678'))
  expect(input('fullName').value).toBe('مريم خالد')
  const shown = { shownName: 'مريم أحمد', shownPhone: '0599123456' }
  const sent = { id: 'the-id', ...shown, fullName: 'مريم خالد', phoneNumber: '0599123456', idNumber: '012345678' }
  expect(Object.fromEntries(vi.mocked(editAccount).mock.calls[0][1])).toEqual(sent)

  vi.mocked(editAccount).mockImplementationOnce(async () => {
    rerender(<EditAccountForm account={{ ...account, fullName: 'مريم خالد' }} />)
    return { success: true, data: null }
  })
  submit()
  await screen.findByText(texts.edit.saved)
  await waitFor(() => expect(input('idNumber').value).toBe(''))
  expect(input('fullName').value).toBe('مريم خالد')
  // The next change is compared with the saved values
  expect(input('shownName').value).toBe('مريم خالد')
})

it('accepts an empty new ID number, but not a wrong one', async () => {
  vi.mocked(editAccount).mockReset().mockResolvedValue({ success: true, data: null })
  render(<EditAccountForm account={account} />)
  fireEvent.change(input('idNumber'), { target: { value: '12' } })
  submit()
  expect(screen.getByRole('alert').textContent).toBe(messages.account.idNumberInvalid)
  expect(editAccount).not.toHaveBeenCalled()
  fireEvent.change(input('idNumber'), { target: { value: '' } })
  submit()
  await waitFor(() => expect(editAccount).toHaveBeenCalledOnce())
})

it('sends the same changes with the confirmation after a warning', async () => {
  const fingerprint = 'a'.repeat(64)
  const warnings = [{ student: null, fingerprint, warnings: [{ code: 'W58' as const, params: {} }] }]
  vi.mocked(editAccount).mockReset().mockResolvedValueOnce({ success: false, warnings }).mockResolvedValueOnce({ success: true, data: null })
  render(<EditAccountForm account={account} />)
  fireEvent.change(input('idNumber'), { target: { value: 'KB7654321' } })
  submit()
  const dialog = await screen.findByRole('dialog')
  expect(dialog.textContent).toContain(messages.warning.W58)
  expect(dialog.textContent).not.toMatch(/7654321/)
  fireEvent.click(screen.getByRole('button', { name: messages.warning.continue }))
  await screen.findByText(texts.edit.saved)
  const [first, second] = vi.mocked(editAccount).mock.calls.map(([, form]) => Object.fromEntries(form))
  expect(second).toEqual({ ...first, confirmed: fingerprint })
  expect(input('idNumber').value).toBe('')
})
