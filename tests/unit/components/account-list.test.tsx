// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as actions from '@/app/actions/account-management'
import { AccountList } from '@/components/accounts/AccountList'
import type { Account } from '@/lib/accounts'
import { leftToRight, messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/app/actions/account-management', () => ({
  deactivateAccount: vi.fn(),
  reactivateAccount: vi.fn(),
}))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const texts = messages.accounts
const account = (id: string, fullName: string, active = true): Account => ({
  id, fullName, active, phoneNumber: '0599123456', maskedIdNumber: '****5678', role: 'ADMIN',
})
const ACCOUNTS = [account('own', 'أنا'), account('other', 'مريم'), account('old', 'خالد', false)]
const button = (name: string) => screen.getByRole('button', { name })
/** Without CSS both are there: the cards of a phone and the table of a computer (19.9) */
const LAYOUTS = [['cards', 'list'], ['table', 'table']] as const
const label = (change: 'deactivate' | 'reactivate', name: string) => `${texts[change].open}: ${name}`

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

describe.each(LAYOUTS)('the account list as %s', (_layout, role) => {
  const inList = () => within(screen.getByRole(role))
  const own = (name: string) => inList().getByRole('button', { name })

  it('offers the right change for each account, and not the deactivation of the own one', () => {
    const names = inList().getAllByRole('button').map((element) => element.getAttribute('aria-label'))
    expect(names).toEqual([
      label('deactivate', 'مريم'),
      label('reactivate', 'خالد'),
    ])
  })

  it('links only a student to the academic record', () => {
    cleanup()
    render(<AccountList accounts={[...ACCOUNTS, { ...account('s', 'سلمى'), role: 'STUDENT' }]} ownId="own" />)
    const links = inList().getAllByRole('link', { name: `${messages.academics.pages.record}: سلمى` })
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/admin/students/s'])
  })

  it('tells two people with the same name apart by the end of the ID number, also in the dialog', () => {
    cleanup()
    const twin = { ...account('twin', 'مريم'), maskedIdNumber: '****1234' }
    render(<AccountList accounts={[...ACCOUNTS, twin]} ownId="own" />)
    expect(own(label('deactivate', `مريم ${leftToRight('****5678')}`))).toBeTruthy()
    fireEvent.click(own(label('deactivate', `مريم ${leftToRight('****1234')}`)))
    expect(screen.getByRole('dialog', { name: `${texts.deactivate.title} مريم ${leftToRight('****1234')}` })).toBeTruthy()
    expect(own(label('reactivate', 'خالد'))).toBeTruthy()
  })

  it('sends nothing before the confirmation, and nothing after going back', () => {
    fireEvent.click(own(label('deactivate', 'مريم')))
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
    fireEvent.click(own(label(change, name)))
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
    fireEvent.click(own(label('deactivate', 'مريم')))
    fireEvent.click(button(texts.deactivate.open))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(key === 'busy' ? messages.auth.busy : messages.account.cannotDeactivateLastAdmin)
    await waitFor(() => expect(button(texts.deactivate.open)).toBeTruthy())
  })
})

describe('the table of the accounts', () => {
  it('has a head for every column, and the name as the head of its row', () => {
    const table = within(screen.getByRole('table', { name: texts.title }))
    expect(table.getAllByRole('columnheader').map((head) => head.textContent)).toEqual([
      texts.fullName, texts.role, messages.fields.phoneNumber, messages.fields.idNumber, texts.status, texts.list.actions,
    ])
    const row = table.getByRole('row', { name: /خالد/ })
    expect(within(row).getByRole('rowheader').textContent).toBe('خالد')
    expect(within(row).getAllByRole('cell').slice(0, 4).map((cell) => cell.textContent)).toEqual([
      messages.roles.ADMIN, '0599123456', '****5678', texts.inactive,
    ])
  })

  it('is not there without an account', () => {
    cleanup()
    render(<AccountList accounts={[]} ownId="own" />)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText(texts.list.empty)).toBeTruthy()
  })
})
