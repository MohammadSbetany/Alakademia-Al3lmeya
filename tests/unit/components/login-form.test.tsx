// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import LoginPage from '@/app/login/page'
import { getMessage, messages } from '@/lib/i18n'

vi.mock('@/app/actions/auth', () => ({ loginUser: vi.fn() }))
// A visitor without a session
vi.mock('@/lib/auth', async () => ({
  ...(await vi.importActual<object>('@/lib/auth/exam-link')),
  redirectLoggedIn: vi.fn(),
}))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const { fields } = messages
const LABELS = [fields.phoneNumber, fields.idNumber]
const GOOD = ['0599123456', '012345678']

const input = (label: string) =>
  screen.getByLabelText(`${label} (${messages.ui.required})`) as HTMLInputElement
const values = () => LABELS.map((label) => input(label).value)
const rememberMe = () => screen.getByLabelText(messages.login.rememberMe) as HTMLInputElement
const alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent)

function fill(typed = GOOD) {
  LABELS.forEach((label, i) => fireEvent.change(input(label), { target: { value: typed[i] } }))
}
const submit = () => fireEvent.click(screen.getByRole('button', { name: messages.login.submit }))

const open = async (query: { expired?: string; exam?: string } = {}) =>
  render(await LoginPage({ searchParams: Promise.resolve(query) }))

beforeEach(() => {
  vi.mocked(loginUser).mockReset()
})

afterEach(cleanup)

describe('the login page', () => {
  it('has only the phone number, the ID number and "remember me"', async () => {
    await open()
    expect(values()).toEqual(['', ''])
    expect([...document.querySelectorAll('input')].map(({ name }) => name)).toEqual(['phoneNumber', 'idNumber', 'rememberMe'])
    expect(rememberMe().checked).toBe(false)
    expect(screen.queryByRole('link')).toBeNull()
    expect(alerts()).toEqual([])
  })

  it.each([false, true])('sends what was typed, with "remember me": %s', async (remember) => {
    await open()
    fill()
    if (remember) fireEvent.click(rememberMe())
    submit()
    await waitFor(() => expect(loginUser).toHaveBeenCalledOnce())
    const [, form] = vi.mocked(loginUser).mock.calls[0]
    const [phoneNumber, idNumber] = GOOD
    expect(Object.fromEntries(form)).toEqual({ phoneNumber, idNumber, ...(remember && { rememberMe: 'on' }) })
  })

  it('sends nothing and keeps everything that was typed while there is no connection', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await open()
    fill()
    submit()
    await waitFor(() => expect(alerts()).toEqual([messages.connection.noAnswer]))
    expect(values()).toEqual(GOOD)
    expect(loginUser).not.toHaveBeenCalled()

    online.mockReturnValue(true)
    submit()
    await waitFor(() => expect(loginUser).toHaveBeenCalledOnce())
    online.mockRestore()
  })

  it.each([
    ['LostAnswer', messages.connection.noAnswer],
    ['Error', messages.auth.busy],
  ])('keeps the page and what was typed when the login ends with the error "%s"', async (name, text) => {
    vi.mocked(loginUser).mockRejectedValueOnce(Object.assign(new Error('x'), { name }))
    await open()
    fill()
    fireEvent.click(rememberMe())
    submit()
    await waitFor(() => expect(alerts()).toEqual([text]))
    expect(values()).toEqual(GOOD)
    expect(rememberMe().checked).toBe(true)
    submit()
    await waitFor(() => expect(loginUser).toHaveBeenCalledTimes(2))
  })

  it('shows every mistake at its field, and sends nothing', async () => {
    await open()
    submit()
    expect(alerts()).toEqual([messages.account.phoneInvalid, messages.account.idNumberInvalid])
    await waitFor(() => expect(document.activeElement).toBe(input(fields.phoneNumber)))
    expect(loginUser).not.toHaveBeenCalled()
  })

  it('asks once about an ID number of digits that are not 9, and then sends it', async () => {
    vi.mocked(loginUser).mockResolvedValue({ success: false, error: 'auth.invalidCredentials' })
    await open()
    const type = (idNumber: string) => {
      fill([GOOD[0], idNumber])
      submit()
    }
    type('12345678')
    expect(alerts()).toEqual([messages.login.checkIdNumber])
    await waitFor(() => expect(document.activeElement).toBe(input(fields.idNumber)))
    expect(values()).toEqual([GOOD[0], '12345678'])
    // Another one of this kind is a new question
    type('1234567890')
    expect(alerts()).toEqual([messages.login.checkIdNumber])
    expect(loginUser).not.toHaveBeenCalled()

    submit()
    await waitFor(() => expect(loginUser).toHaveBeenCalledOnce())
    // After an answer of the site there is no second question about the same number
    await waitFor(() => expect(alerts()).toEqual([messages.auth.invalidCredentials]))
    submit()
    await waitFor(() => expect(loginUser).toHaveBeenCalledTimes(2))
  })

  it.each(['A123456', 'ab 1234567', '١٢٣٤٥٦٧٨٩'])('sends %s at once', async (idNumber) => {
    await open()
    fill([GOOD[0], idNumber])
    submit()
    await waitFor(() => expect(loginUser).toHaveBeenCalledOnce())
  })

  it('opens the number keyboard, and the one with letters only after the button', async () => {
    await open()
    const field = input(fields.idNumber)
    expect(field.inputMode).toBe('numeric')
    fireEvent.change(field, { target: { value: 'A1' } })
    fireEvent.click(screen.getByRole('button', { name: fields.withLetters }))
    expect([field.inputMode, field.value, document.activeElement]).toEqual(['text', 'A1', field])
    fireEvent.click(screen.getByRole('button', { name: fields.onlyDigits }))
    expect(field.inputMode).toBe('numeric')
    expect(loginUser).not.toHaveBeenCalled()
  })

  it.each(['auth.invalidCredentials', 'auth.rateLimited', 'auth.busy', 'auth.accountInactive'] as const)(
    'shows %s for the whole form, and keeps what was typed',
    async (error) => {
      vi.mocked(loginUser).mockResolvedValue({ success: false, error })
      await open()
      fill()
      fireEvent.click(rememberMe())
      submit()
      await waitFor(() => expect(alerts()).toEqual([getMessage(error)]))
      // Pointing at one field would say which part was wrong
      expect(document.querySelector('[aria-invalid]')).toBeNull()
      await waitFor(() => expect(values()).toEqual(GOOD))
      expect(rememberMe().checked).toBe(true)
    }
  )

  it('shows the session expired message until the form is sent', async () => {
    vi.mocked(loginUser).mockResolvedValue({ success: false, error: 'auth.invalidCredentials' })
    await open({ expired: '1' })
    expect(alerts()).toEqual([messages.auth.sessionExpired])
    fill()
    submit()
    await waitFor(() => expect(alerts()).toEqual([messages.auth.invalidCredentials]))
  })

  it('sends the exam of the link with every try, also after a wrong one', async () => {
    // The server gives a new answer every time
    vi.mocked(loginUser).mockImplementation(async () => ({ success: false, error: 'auth.invalidCredentials' }))
    const exam = '3f2b8c1e-5d4a-4e6f-8a7b-9c0d1e2f3a4b'
    await open({ exam })
    for (const tries of [1, 2]) {
      fill()
      submit()
      await waitFor(() => expect(loginUser).toHaveBeenCalledTimes(tries))
      await waitFor(() => expect(alerts()).toEqual([messages.auth.invalidCredentials]))
    }
    expect(vi.mocked(loginUser).mock.calls.map(([, form]) => form.get('exam'))).toEqual([exam, exam])
  })
})
