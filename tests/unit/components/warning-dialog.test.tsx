// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useChange } from '@/components/academics/use-change'
import { WarningDialog } from '@/components/academics/WarningDialog'
import { StatusBadge } from '@/components/ui/StatusBadge'
import type { Outcome } from '@/lib/academics/change'
import type { WarningGroup } from '@/lib/academics/warnings'
import type { BankQuestion, SaveOutcome } from '@/lib/question-bank/outcome'
import { messages, warningText } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))

// Tells React that these are tests
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
afterEach(cleanup)

type Input = { name: string; students: string[]; confirmed: string[] }
const action = vi.fn<(input: Input) => Promise<SaveOutcome<null>>>()
const saved = vi.fn()
beforeEach(() => {
  action.mockReset()
  saved.mockReset()
})

function Form() {
  const [name, setName] = useState('')
  const [students, setStudents] = useState(['s1', 's2'])
  const change = useChange<Omit<Input, 'confirmed'>, null>(action, saved)
  return (
    <>
      <input aria-label="name" value={name} onChange={(event) => setName(event.target.value)} />
      <button onClick={() => change.submit({ name, students })}>send</button>
      <p>{change.error?.text}</p>
      <p>{change.twin && `${change.twin.reason}: ${change.twin.question.text}`}</p>
      <p>{students.join()}</p>
      <WarningDialog
        groups={change.groups}
        pending={change.pending}
        adminOnly={change.adminOnly}
        onConfirm={change.confirm}
        onBack={change.back}
        onDrop={(id) => {
          const rest = students.filter((other) => other !== id)
          setStudents(rest)
          change.drop(id, (input) => (rest.length > 0 ? { ...input, students: rest } : null))
        }}
      />
    </>
  )
}

const W2 = { code: 'W2', params: { count: 4, semester: 'FIRST' } } as const
const W1 = { code: 'W1', params: { count: 4, semester: 'FIRST', subjects: ['فقه', 'نحو'] as string[] } } as const
const W9 = { code: 'W9', params: {} } as const
const general: WarningGroup = { student: null, warnings: [W2], fingerprint: 'a' }
const first: WarningGroup = { student: { id: 's1', name: 'مريم' }, warnings: [W1], fingerprint: 'b' }
const second: WarningGroup = { student: { id: 's2', name: 'خالد' }, warnings: [W9], fingerprint: 'c' }

const warn = (...warnings: WarningGroup[]) => ({ success: false as const, warnings })
const OK = { success: true as const, data: null }
const button = (name: string) => screen.getByRole('button', { name })
const dialog = () => screen.queryByRole('dialog')

async function send(name = 'typed') {
  render(<Form />)
  fireEvent.change(screen.getByLabelText('name'), { target: { value: name } })
  fireEvent.click(button('send'))
  await waitFor(() => expect(action).toHaveBeenCalled())
}

describe('the warning dialog', () => {
  it('has the title, the question and both buttons, and every warning under its student', async () => {
    action.mockResolvedValue(warn(general, first, second))
    await send()
    const box = await screen.findByRole('dialog')
    expect(within(box).getByRole('heading', { level: 2 }).textContent).toBe(messages.warning.title)
    for (const text of [messages.warning.question, warningText(W2), warningText(W1), warningText(W9)]) {
      expect(box.textContent).toContain(text)
    }
    expect(box.textContent).toContain(['فقه', 'نحو'].join(messages.ui.listSeparator))
    expect(within(box).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['مريم', 'خالد'])
    expect(button(messages.warning.continue)).toBeDefined()
    expect(document.activeElement).toBe(button(messages.ui.cancel))
  })

  it('sends nothing after "back", and the form keeps its values', async () => {
    action.mockResolvedValue(warn(general))
    await send()
    fireEvent.click(await screen.findByRole('button', { name: messages.ui.cancel }))
    expect(dialog()).toBeNull()
    expect(action).toHaveBeenCalledOnce()
    expect(saved).not.toHaveBeenCalled()
    expect((screen.getByLabelText('name') as HTMLInputElement).value).toBe('typed')
  })

  it('sends the same input with the fingerprints after "continue"', async () => {
    action.mockResolvedValueOnce(warn(general, first)).mockResolvedValueOnce(OK)
    await send()
    fireEvent.click(await screen.findByRole('button', { name: messages.warning.continue }))
    await waitFor(() => expect(saved).toHaveBeenCalledOnce())
    const input = { name: 'typed', students: ['s1', 's2'] }
    expect(action.mock.calls).toEqual([[{ ...input, confirmed: [] }], [{ ...input, confirmed: ['a', 'b'] }]])
    expect(dialog()).toBeNull()
  })

  it('takes a student out, with their warnings', async () => {
    action.mockResolvedValueOnce(warn(general, first, second)).mockResolvedValueOnce(OK)
    await send()
    fireEvent.click(await screen.findByRole('button', { name: `${messages.academics.new.takeOut}: مريم` }))
    expect(screen.getByRole('dialog').textContent).not.toContain('مريم')
    expect(screen.getByText('s2')).toBeDefined()
    fireEvent.click(button(messages.warning.continue))
    await waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(action).toHaveBeenLastCalledWith({ name: 'typed', students: ['s2'], confirmed: ['a', 'c'] })
  })

  it('says that nothing was saved when the last student with a warning is taken out', async () => {
    action.mockResolvedValueOnce(warn(first)).mockResolvedValueOnce(OK)
    await send()
    fireEvent.click(await screen.findByRole('button', { name: `${messages.academics.new.takeOut}: مريم` }))
    expect(dialog()).toBeNull()
    expect(screen.getByText(messages.warning.nothingSaved)).toBeDefined()
    expect(saved).not.toHaveBeenCalled()
    // The others can be sent now, and the text goes
    fireEvent.click(button('send'))
    await waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(action).toHaveBeenLastCalledWith({ name: 'typed', students: ['s2'], confirmed: [] })
    expect(screen.queryByText(messages.warning.nothingSaved)).toBeNull()
  })

  it('does not go on with nobody, also when a warning about the whole class is left', async () => {
    action.mockResolvedValueOnce(warn(general, first, second))
    await send()
    fireEvent.click(await screen.findByRole('button', { name: `${messages.academics.new.takeOut}: مريم` }))
    expect(dialog()).not.toBeNull()
    fireEvent.click(button(`${messages.academics.new.takeOut}: خالد`))
    expect(dialog()).toBeNull()
    expect(screen.getByText(messages.warning.nothingSaved)).toBeDefined()
    expect(action).toHaveBeenCalledOnce()
  })

  it('replaces the old warnings with new ones', async () => {
    action.mockResolvedValueOnce(warn(general)).mockResolvedValueOnce(warn(second))
    await send()
    fireEvent.click(await screen.findByRole('button', { name: messages.warning.continue }))
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain(warningText(W9)))
    expect(screen.getByRole('dialog').textContent).not.toContain(warningText(W2))
  })

  it('has no "continue" for an error', async () => {
    action.mockResolvedValue({ success: false, error: 'academics.classNameTaken', field: 'name' })
    await send()
    await screen.findByText(messages.academics.classNameTaken)
    expect(dialog()).toBeNull()
    expect(screen.queryByRole('button', { name: messages.warning.continue })).toBeNull()
  })

  it('says that the connection is lost when there is no answer, and keeps the values', async () => {
    action.mockRejectedValue(new Error('offline'))
    await send()
    await screen.findByText(messages.questionBank.connectionLost)
    expect((screen.getByLabelText('name') as HTMLInputElement).value).toBe('typed')
  })

  it.each(['duplicate', 'similar', 'changed'] as const)('passes on a %s question, without a dialog', async (reason) => {
    const question: BankQuestion = {
      id: 'q', version: 2, hidden: false, text: 'سؤال آخر', options: ['1', '2', '3', '4'],
      optionKeys: [1, 2, 3, 4], correctKey: 1, difficulty: 'EASY',
    }
    action.mockResolvedValueOnce({ success: false, reason, question }).mockResolvedValueOnce(OK)
    await send()
    await screen.findByText(`${reason}: ${question.text}`)
    expect(dialog()).toBeNull()
    expect(saved).not.toHaveBeenCalled()
    // It is gone with the next try
    fireEvent.click(button('send'))
    await waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(screen.queryByText(`${reason}: ${question.text}`)).toBeNull()
  })

  it('gives a teacher no button to go on', async () => {
    action.mockResolvedValue({ success: false, warnings: [general, first], adminOnly: true })
    await send()
    const box = await screen.findByRole('dialog')
    expect(box.textContent).toContain(warningText(W2))
    expect(box.textContent).toContain(messages.warning.adminOnly)
    expect(box.textContent).not.toContain(messages.warning.question)
    expect(within(box).getAllByRole('button').map((b) => b.textContent)).toEqual([messages.ui.cancel])
  })

  it('shows each old and new grade below all warnings, also those of a second group (grades 1.3)', async () => {
    const grade = (name: string, old: string, now: string): WarningGroup =>
      ({ student: null, warnings: [{ code: 'W49', params: { count: 1, students: [{ name, old, new: now }] } }], fingerprint: name })
    action.mockResolvedValue(warn(grade('سارة', '75', '65'), grade('عمر', '49', '50'), second))
    await send()
    const text = (await screen.findByRole('dialog')).textContent!
    const change = (name: string, old: string, now: string) => `${name}${old} ← ${messages.grades.becomes} ${now}`
    expect(text).toContain(change('سارة', '75', '65') + change('عمر', '49', '50'))
    expect(text.indexOf('سارة')).toBeGreaterThan(text.indexOf(warningText(W9)))
  })

  it('keeps the buttons outside the part that scrolls', async () => {
    action.mockResolvedValue(warn(general, first, second))
    await send()
    const box = await screen.findByRole('dialog')
    const scrolls = box.querySelector('.overflow-y-auto')!
    expect(scrolls.textContent).toContain(warningText(W9))
    expect(scrolls.contains(button(messages.warning.continue))).toBe(false)
    expect(scrolls.contains(button(messages.ui.cancel))).toBe(false)
  })
})

describe('the badge', () => {
  it('always has text', () => {
    render(<StatusBadge tone="neutral">{messages.academics.inactive}</StatusBadge>)
    expect(screen.getByText(messages.academics.inactive)).toBeDefined()
  })
})
