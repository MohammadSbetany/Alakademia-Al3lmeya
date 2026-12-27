// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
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
