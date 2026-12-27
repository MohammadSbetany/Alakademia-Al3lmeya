// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import LoginPage from '@/app/login/page'
import { getMessage, messages } from '@/lib/i18n'

vi.mock('@/app/actions/auth', () => ({ loginUser: vi.fn() }))
// A visitor without a session
vi.mock('@/lib/auth', () => ({ redirectLoggedIn: vi.fn() }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const { fields } = messages
const LABELS = [fields.phoneNumber, fields.idNumber, fields.password]
const GOOD = ['0599123456', '012345678', 'my password']

const input = (label: string) =>
  screen.getByLabelText(`${label} (${messages.ui.required})`) as HTMLInputElement
const values = () => LABELS.map((label) => input(label).value)
const rememberMe = () => screen.getByLabelText(messages.login.rememberMe) as HTMLInputElement
const alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent)

function fill(typed = GOOD) {
  LABELS.forEach((label, i) => fireEvent.change(input(label), { target: { value: typed[i] } }))
}
const submit = () => fireEvent.click(screen.getByRole('button', { name: messages.login.submit }))

const open = async (query: { expired?: string } = {}) =>
  render(await LoginPage({ searchParams: Promise.resolve(query) }))

beforeEach(() => {
  vi.mocked(loginUser).mockReset()
})

afterEach(cleanup)

describe('the login page', () => {
  it('has the three fields, "remember me" and the link to the activation page', async () => {
    await open()
    expect(values()).toEqual(['', '', ''])
    expect(input(fields.password).type).toBe('password')
    expect(rememberMe().checked).toBe(false)
    expect(screen.getByRole('link', { name: messages.activate.title }).getAttribute('href')).toBe('/activate')
    expect(alerts()).toEqual([])
  })

  it.each([false, true])('sends what was typed, with "remember me": %s', async (remember) => {
    await open()
    fill()
    if (remember) fireEvent.click(rememberMe())
    submit()
    await waitFor(() => expect(loginUser).toHaveBeenCalledOnce())
    const [, form] = vi.mocked(loginUser).mock.calls[0]
    const [phoneNumber, idNumber, password] = GOOD
    expect(Object.fromEntries(form)).toEqual({ phoneNumber, idNumber, password, ...(remember && { rememberMe: 'on' }) })
  })

  it('sends nothing and keeps everything that was typed while there is no connection', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await open()
    fill()
    submit()
    await waitFor(() => expect(alerts()).toEqual([messages.auth.busy]))
    expect(values()).toEqual(GOOD)
    expect(loginUser).not.toHaveBeenCalled()

    online.mockReturnValue(true)
    submit()
    await waitFor(() => expect(loginUser).toHaveBeenCalledOnce())
    online.mockRestore()
  })

  it('shows every mistake at its field, and sends nothing', async () => {
    await open()
    submit()
    expect(alerts()).toEqual([
      messages.account.phoneInvalid,
      messages.account.idNumberInvalid,
      messages.ui.fieldRequired,
    ])
    await waitFor(() => expect(document.activeElement).toBe(input(fields.phoneNumber)))
    expect(loginUser).not.toHaveBeenCalled()
  })

  it.each(['auth.invalidCredentials', 'auth.rateLimited', 'auth.busy', 'auth.accountInactive'] as const)(
    'shows %s for the whole form, and empties only the password',
    async (error) => {
      vi.mocked(loginUser).mockResolvedValue({ success: false, error })
      await open()
      fill()
      fireEvent.click(rememberMe())
      submit()
      await waitFor(() => expect(alerts()).toEqual([getMessage(error)]))
      // Pointing at one field would say which part was wrong
      expect(document.querySelector('[aria-invalid]')).toBeNull()
      await waitFor(() => expect(values()).toEqual([GOOD[0], GOOD[1], '']))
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
})
