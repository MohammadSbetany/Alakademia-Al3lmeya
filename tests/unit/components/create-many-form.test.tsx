// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManyAccounts } from '@/app/actions/account-management'
import { CreateManyForm } from '@/components/accounts/CreateManyForm'
import { fillText, messages } from '@/lib/i18n'

vi.mock('@/app/actions/account-management', () => ({ createAccount: vi.fn(), createManyAccounts: vi.fn() }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const texts = messages.accounts.many
const GOOD = 'مريم أحمد\t0599123456\t012345678'
const OTHER = 'علي حسن\t0599123457\t012345679'
const SHORT = 'سعاد\t0599123458\t1234'
const NUMBERS = ['0599123456', '012345678', '0599123457', '012345679']

const area = () => screen.getByLabelText(new RegExp(texts.lines)) as HTMLTextAreaElement
const role = () => screen.getByLabelText(new RegExp(messages.accounts.role)) as HTMLSelectElement
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const submit = (count: number) => fillText(texts.submit, { count })
const line = (number: number) =>
  within(screen.getByRole('heading', { level: 4, name: new RegExp(`${fillText(texts.line, { line: number })}(?!\\d)`) }).closest('li')!)
function preview(text: string, chosen = 'STUDENT') {
  fireEvent.change(area(), { target: { value: text } })
  fireEvent.change(role(), { target: { value: chosen } })
  click(texts.check)
}

beforeEach(() => {
  vi.mocked(createManyAccounts).mockReset()
  render(<CreateManyForm />)
})
afterEach(cleanup)

describe('the form for many accounts', () => {
  it('cannot put the text into an address, and keeps it away from spelling services', () => {
    expect(document.querySelector('form, [name]')).toBeNull()
    expect(area().getAttribute('spellcheck')).toBe('false')
    expect(area().getAttribute('autocomplete')).toBe('off')
    expect([...role().options].map(({ value }) => value)).toEqual(['', 'TEACHER', 'STUDENT'])
  })

  it('shows what is missing at its field', () => {
    click(texts.check)
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([texts.empty, messages.account.roleInvalid])
    expect(document.activeElement).toBe(area())
    expect(screen.queryByText(texts.preview)).toBeNull()
  })

  it('shows every line with its reasons, without sending anything', () => {
    preview(`الاسم\tالهاتف\tالهوية\n${GOOD}\n\n${SHORT}\nخالد`)
    const result = document.activeElement!.textContent
    expect(result).toContain(fillText(texts.right, { count: 1 }))
    expect(result).toContain(fillText(texts.wrong, { count: 2 }))
    expect(result).toContain(fillText(texts.header, { line: 1 }))
    expect(line(2).getByText('012345678')).toBeTruthy()
    expect(line(2).queryByRole('button')).toBeNull()
    const fix = line(4).getByRole('button', { name: fillText(texts.fix, { line: 4 }) })
    expect(document.getElementById(fix.getAttribute('aria-describedby')!)!.textContent).toContain(messages.account.idNumberInvalid)
    expect(line(5).getByText(texts.columns)).toBeTruthy()

    fireEvent.click(fix)
    expect(document.activeElement).toBe(area())
    expect(area().value.slice(area().selectionStart, area().selectionEnd)).toBe(SHORT)
    expect(createManyAccounts).not.toHaveBeenCalled()
  })

  it('names the other lines with the same number: a mistake for an ID number, a note for a phone', () => {
    const same = Array.from({ length: 8 }, () => 'أ\t0599123456\t012345678').join('\n')
    preview(`${same}\nب\t0599123456\t012345679`)
    expect(line(1).getByText(fillText(texts.sameIdNumber, { lines: '2، 3، 4، 5، 6 …' }))).toBeTruthy()
    expect(line(9).getByText(fillText(texts.samePhoneNumber, { lines: '1، 2، 3، 4، 5 …' }))).toBeTruthy()
    expect(screen.getByRole('button', { name: submit(1) })).toBeTruthy()
  })

  it('asks for a new preview after a change, and keeps the reasons while admin corrects', () => {
    preview(`${GOOD}\n${SHORT}`)
    fireEvent.change(area(), { target: { value: `${GOOD}\nسعاد\t0599123458\t12345` } })
    expect(screen.queryByRole('button', { name: submit(1) })).toBeNull()
    expect(screen.getByText(texts.changed)).toBeTruthy()
    expect(line(2).getByText(messages.account.idNumberInvalid)).toBeTruthy()
    fireEvent.change(area(), { target: { value: `${GOOD}\n${SHORT}` } })
    fireEvent.change(role(), { target: { value: 'TEACHER' } })
    expect(screen.queryByRole('button', { name: submit(1) })).toBeNull()
    click(texts.check)
    expect(screen.getByRole('button', { name: submit(1) })).toBeTruthy()
  })

  it('keeps only the lines without an account, with their reasons', async () => {
    vi.mocked(createManyAccounts).mockResolvedValue({ success: true, data: { created: [1], taken: [4] } })
    preview(`${GOOD}\n\n${SHORT}\n${OTHER}`)
    click(submit(2))
    await waitFor(() => expect(area().value).toBe(`${SHORT}\n${OTHER}`))
    const form = vi.mocked(createManyAccounts).mock.calls[0][0]
    expect(Object.fromEntries(form)).toMatchObject({ role: 'STUDENT' })
    expect(document.activeElement!.textContent).toContain(fillText(texts.done, { count: 1 }))
    expect(document.activeElement!.textContent).toContain(texts.rest)
    expect(line(1).getByText(messages.account.idNumberInvalid)).toBeTruthy()
    expect(line(2).getByText(messages.account.idNumberTaken)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^إنشاء/ })).toBeNull()
    expect(document.body.innerHTML).not.toContain('012345678')
  })

  it('ends without any number, and then gives an empty form', async () => {
    vi.mocked(createManyAccounts).mockResolvedValue({ success: true, data: { created: [1, 2], taken: [] } })
    preview(`${GOOD}\n${OTHER}`)
    click(submit(2))
    await screen.findByText(fillText(texts.done, { count: 2 }))
    expect(document.activeElement!.textContent).toContain(texts.canLogIn)
    for (const number of NUMBERS) expect(document.body.innerHTML).not.toContain(number)
    click(texts.another)
    expect(area().value).toBe('')
  })

  /** As patientFetch() throws it */
  const failure = (name: string) => Object.assign(new Error('A Server Action got no answer'), { name })

  it('keeps the text without an answer, and says the truth after the second try', async () => {
    vi.mocked(createManyAccounts).mockRejectedValueOnce(failure('LostAnswer'))
      .mockResolvedValueOnce({ success: true, data: { created: [], taken: [1, 2] } })
    preview(`${GOOD}\n${OTHER}`)
    click(submit(2))
    await screen.findByText(texts.noAnswer)
    expect(area().value).toBe(`${GOOD}\n${OTHER}`)
    // Never by itself: admin decides
    expect(createManyAccounts).toHaveBeenCalledTimes(1)
    click(submit(2))
    await screen.findByText(texts.restAfterLost)
    expect(screen.getByText(texts.none)).toBeTruthy()
    expect(area().value).toBe(`${GOOD}\n${OTHER}`)
    expect(line(2).getByText(messages.account.idNumberTaken)).toBeTruthy()
  })

  it('says only that there is no connection when nothing left the device', async () => {
    vi.mocked(createManyAccounts).mockRejectedValueOnce(failure('Offline'))
      .mockResolvedValueOnce({ success: true, data: { created: [1], taken: [2] } })
    preview(`${GOOD}\n${OTHER}`)
    click(submit(2))
    await screen.findByText(messages.connection.noAnswer)
    click(submit(2))
    await screen.findByText(texts.rest)
    expect(screen.queryByText(texts.restAfterLost)).toBeNull()
  })

  it('counts a busy site as unsure too', async () => {
    vi.mocked(createManyAccounts).mockResolvedValue({ success: false, error: 'auth.busy' })
    preview(GOOD)
    click(submit(1))
    await screen.findByText(texts.noAnswer)
  })
})
