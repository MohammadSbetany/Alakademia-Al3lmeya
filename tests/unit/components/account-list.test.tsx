// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as actions from '@/app/actions/account-management'
import { AccountList } from '@/components/accounts/AccountList'
import type { Account } from '@/lib/accounts'
import { messages } from '@/lib/i18n'

const { router } = vi.hoisted(() => ({ router: { refresh: vi.fn() } }))
vi.mock('next/navigation', () => ({ useRouter: () => router, unstable_rethrow: vi.fn() }))
vi.mock('@/app/actions/account-management', () => ({
  deactivateAccount: vi.fn(),
  reactivateAccount: vi.fn(),
  resetLogin: vi.fn(),
}))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const texts = messages.accounts
const account = (id: string, fullName: string, active = true): Account => ({
  id, fullName, active, phoneNumber: '0599123456', maskedIdNumber: '****5678', role: 'ADMIN',
})
const ACCOUNTS = [account('own', 'أنا'), account('other', 'مريم'), account('old', 'خالد', false)]
const button = (name: string) => screen.getByRole('button', { name })
const label = (change: 'deactivate' | 'reactivate' | 'reset', name: string) => `${texts[change].open}: ${name}`

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
beforeEach(() => {
  vi.resetAllMocks()
  render(<AccountList accounts={ACCOUNTS} ownId="own" />)
})
afterEach(cleanup)

describe('the account list', () => {
  it('offers the right change for each account, and not the deactivation of the own one', () => {
    const names = screen.getAllByRole('button').map((element) => element.getAttribute('aria-label'))
    expect(names).toEqual([
      label('reset', 'أنا'),
      label('reset', 'مريم'),
      label('deactivate', 'مريم'),
      label('reactivate', 'خالد'),
    ])
  })

  it('sends nothing before the confirmation, and nothing after going back', () => {
    fireEvent.click(button(label('deactivate', 'مريم')))
    expect(screen.getByRole('dialog', { name: `${texts.deactivate.title} مريم` })).toBeTruthy()
    expect(document.activeElement).toBe(button(messages.ui.cancel))
    fireEvent.click(button(messages.ui.cancel))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(actions.deactivateAccount).not.toHaveBeenCalled()
  })

  it.each([
    ['deactivate', 'مريم', 'other', 'deactivateAccount'],
    ['reactivate', 'خالد', 'old', 'reactivateAccount'],
  ] as const)('sends the confirmed %s once, and says that it is done', async (change, name, id, action) => {
    vi.mocked(actions[action]).mockResolvedValue({ success: true, data: null })
    fireEvent.click(button(label(change, name)))
    fireEvent.click(button(texts[change].open))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(vi.mocked(actions[action]).mock.calls).toEqual([[id]])
    const notice = screen.getByText(`${texts[change].done} ${name}`)
    await waitFor(() => expect(document.activeElement).toBe(notice))
  })

  it.each([
    ['an answer', () => Promise.resolve({ success: false, error: 'account.cannotDeactivateLastAdmin' } as const), 'cannotDeactivateLastAdmin'],
    ['a lost connection', () => Promise.reject(new TypeError('Failed to fetch')), 'busy'],
  ])('shows %s as an error in the dialog, and lets admin try again', async (_case, answer, key) => {
    vi.mocked(actions.deactivateAccount).mockImplementationOnce(answer)
    fireEvent.click(button(label('deactivate', 'مريم')))
    fireEvent.click(button(texts.deactivate.open))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(key === 'busy' ? messages.auth.busy : messages.account.cannotDeactivateLastAdmin)
    await waitFor(() => expect(button(texts.deactivate.open)).toBeTruthy())
  })

  it.each([
    ['مريم', texts.reset.text, 0],
    ['أنا', texts.reset.ownText, 1],
  ])('shows the new code of %s once, and refreshes only after the own reset', async (name, warning, refreshes) => {
    vi.mocked(actions.resetLogin).mockResolvedValue({ success: true, data: { code: '012345' } })
    fireEvent.click(button(label('reset', name)))
    expect(screen.getByText(warning)).toBeTruthy()
    fireEvent.click(button(texts.reset.open))
    const code = await screen.findByText('012345')
    expect(code.outerHTML).toMatch(/^<bdi dir="ltr"/)
    expect(code.parentElement!.textContent).toBe('رمز التفعيل الجديد (صالح لمدة 7 أيام): 012345')

    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(screen.getByText('012345')).toBeTruthy()
    expect(router.refresh).not.toHaveBeenCalled()

    fireEvent.click(button(messages.ui.close))
    expect(document.body.textContent).not.toContain('012345')
    expect(router.refresh).toHaveBeenCalledTimes(refreshes)
    fireEvent.click(button(label('reset', name)))
    expect(document.body.textContent).not.toContain('012345')
  })
})
