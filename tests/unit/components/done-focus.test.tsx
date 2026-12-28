// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createAccount } from '@/app/actions/account-management'
import { enrollInSubjectAction } from '@/app/actions/student-record'
import { SingleSubjectForm } from '@/components/academics/SingleSubjectForm'
import { CreateAccountForm } from '@/components/accounts/CreateAccountForm'
import { messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/app/actions/student-record', () => ({ enrollInSubjectAction: vi.fn(), replaceSubjectAction: vi.fn() }))
vi.mock('@/app/actions/account-management', () => ({ createAccount: vi.fn() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
afterEach(cleanup)

/** The text of what has the focus at the moment when this text comes on the page. A later effect of React would be too late */
async function focusWith(text: string) {
  const seen: (string | null)[] = []
  const observer = new MutationObserver(() => {
    if (seen.length === 0 && document.body.textContent!.includes(text)) seen.push(document.activeElement!.textContent)
  })
  observer.observe(document.body, { childList: true, subtree: true })
  await waitFor(() => expect(seen).toHaveLength(1))
  observer.disconnect()
  return seen[0]
}

it('one subject: the message comes together with its focus', async () => {
  vi.mocked(enrollInSubjectAction).mockResolvedValue({ success: true, data: { id: 'e1' } } as never)
  render(<SingleSubjectForm studentId="s1" choices={[{
    offeringId: 'o1', classId: 'c1', subject: 'فقه', semester: 'FIRST', year: '2026-2027', className: 'أ', studyYear: 1, rule: 1, earlier: [],
  }]} />)
  fireEvent.click(screen.getAllByRole('radio')[0])
  const button = screen.getByRole('button', { name: messages.academics.new.addSubject })
  button.focus()
  fireEvent.click(button)
  expect(await focusWith(messages.academics.new.saved)).toBe(messages.academics.new.saved)
})

it('a new account: the message comes together with its focus', async () => {
  vi.mocked(createAccount).mockResolvedValue({ success: true, data: { fullName: 'مريم' } })
  render(<CreateAccountForm />)
  const values = { fullName: 'مريم أحمد', phoneNumber: '0599123456', idNumber: '012345678', role: 'TEACHER' }
  for (const [name, value] of Object.entries(values)) fireEvent.change(document.querySelector(`[name=${name}]`)!, { target: { value } })
  const button = screen.getByRole('button', { name: messages.accounts.create.title })
  button.focus()
  fireEvent.click(button)
  const { done, canLogIn } = messages.accounts.create
  expect(await focusWith(canLogIn)).toBe(`${done} مريم${canLogIn}`)
})
