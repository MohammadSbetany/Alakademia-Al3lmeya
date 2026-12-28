// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { QuestionPager, usePager, type ShownQuestion } from '@/components/exam-taking/QuestionPager'
import { SubmitDialog } from '@/components/exam-taking/SubmitDialog'
import { fillText, messages } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
// jsdom has no modal dialogs
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

const t = messages.examTaking
const question = (id: string, points?: string): ShownQuestion => ({
  id, text: `text ${id}`, options: [3, 1, 4, 2].map((key) => ({ key, text: `${id} option ${key}` })), ...(points && { points }),
})
const three = [question('a', '1'), question('b', '2.50'), question('c', '1')]
const onChoose = vi.fn()

let change: (next: { questions?: ShownQuestion[]; answers?: [string, number][] }) => void
function Page(first: { questions: ShownQuestion[]; answers?: [string, number][] }) {
  const [now, setNow] = useState(first)
  const [asking, setAsking] = useState(false)
  change = (next) => act(() => setNow((old) => ({ ...old, ...next })))
  const pager = usePager(now.questions, new Map(now.answers))
  return (
    <>
      <button onClick={() => setAsking(true)}>ask</button>
      <QuestionPager pager={pager} onChoose={onChoose} note={(q) => q.id === 'b' && <p>note of b</p>} />
      <SubmitDialog
        open={asking} pager={pager} sending={false} failed={false} onSubmit={() => {}} onClose={() => setAsking(false)}
      />
    </>
  )
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const heading = () => screen.getByRole('heading', { level: 2 })
const at = (number: number, count = 3) => expect(heading().textContent).toContain(fillText(t.question, { number, count }))

describe('QuestionPager', () => {
  it('shows the question, its points, and four options with letters from top to bottom', () => {
    render(<Page questions={three} answers={[['a', 1]]} />)
    at(2)
    expect(heading().textContent).toContain('2.5')
    expect(heading().textContent).not.toContain('2.50')
    expect(screen.getByRole('group', { name: 'text b' })).toBeDefined()
    expect(screen.getAllByRole('radio').map((radio) => radio.closest('label')!.textContent)).toEqual([
      `${t.letters.a})b option 3`, `${t.letters.b})b option 1`, `${t.letters.c})b option 4`, `${t.letters.d})b option 2`,
    ])
    expect(screen.getByText('note of b')).toBeDefined()
  })

  it('works without points, and for questions that come later', () => {
    render(<Page questions={[]} />)
    expect(screen.queryByRole('radio')).toBeNull()
    change({ questions: [question('a')], answers: [['a', 1]] })
    expect(heading().textContent).toBe(fillText(t.question, { number: 1, count: 1 }))
    expect((screen.getByRole('button', { name: t.previous }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: t.next }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('tells the caller the key of the option, not its place', () => {
    render(<Page questions={three} />)
    fireEvent.click(screen.getByLabelText(/a option 3/))
    expect(onChoose).toHaveBeenLastCalledWith('a', 3)
    change({ answers: [['a', 3]] })
    at(1) // An answer opens no other question
    expect((screen.getByLabelText(/a option 3/) as HTMLInputElement).checked).toBe(true)
  })

  it('moves the focus only to a question that the student opens', () => {
    render(<Page questions={three} />)
    expect(document.activeElement).toBe(document.body)
    press(t.next)
    at(2)
    expect(document.activeElement).toBe(heading())
    const radio = screen.getAllByRole('radio')[0]
    radio.focus()
    change({ questions: [question('new'), ...three], answers: [['c', 1]] })
    at(3, 4) // The same question at another place
    expect(document.activeElement).toBe(radio)
    press(t.previous)
    at(2, 4)
  })

  it('opens a question from the list of all, which says in words what is answered', () => {
    render(<Page questions={three} answers={[['b', 1]]} />)
    press(t.all)
    const list = within(screen.getByRole('dialog', { name: t.all }))
    expect(list.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      `1${t.unanswered}`, `2✓ ${t.answered}`, `3${t.unanswered}`,
    ])
    expect(document.activeElement).toBe(list.getAllByRole('button')[0])
    fireEvent.click(list.getAllByRole('button')[2])
    expect(screen.queryByRole('dialog')).toBeNull()
    at(3)
    expect(document.activeElement).toBe(heading())
  })

  it('shows the question in the place of a removed one, and gives it the lost focus', () => {
    render(<Page questions={three} />)
    press(t.next)
    screen.getAllByRole('radio')[0].focus()
    change({ questions: [three[0], three[2]] })
    at(2, 2)
    expect(screen.getByRole('group', { name: 'text c' })).toBeDefined()
    expect(document.activeElement).toBe(heading())
    change({ questions: [three[0]] })
    at(1, 1)
  })
})

describe('SubmitDialog', () => {
  it('shows how many answers are missing, and opens the first of them', () => {
    render(<Page questions={three} answers={[['a', 1]]} />)
    press(t.previous)
    press('ask')
    const dialog = within(screen.getByRole('dialog', { name: t.submit }))
    expect(dialog.getByText(t.confirmSubmit)).toBeDefined()
    // A part of the text that a screen reader says when the dialog opens
    const text = document.getElementById(screen.getByRole('dialog').getAttribute('aria-describedby')!)!
    expect(text.textContent).toContain(fillText(t.missing, { count: 2 }))
    fireEvent.click(dialog.getByRole('button', { name: messages.examTakingNew.firstMissing }))
    expect(screen.queryByRole('dialog', { name: t.submit })).toBeNull()
    at(2)
    expect(document.activeElement).toBe(heading())
  })

  const dialog = (props: Partial<Parameters<typeof SubmitDialog>[0]> = {}) => (
    <SubmitDialog
      open pager={{ missing: [], go: () => {} }} sending={false} failed={false} onSubmit={() => {}} onClose={() => {}} {...props}
    />
  )
  it('submits only after the confirmation, also with everything answered', () => {
    const onSubmit = vi.fn()
    const onClose = vi.fn()
    render(dialog({ onSubmit, onClose }))
    expect(screen.queryByText(/0/)).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: t.back }))
    press(t.back)
    expect(onClose).toHaveBeenCalledOnce()
    expect(onSubmit).not.toHaveBeenCalled()
    press(t.submit)
    expect(onSubmit).toHaveBeenCalledOnce()
  })

  it('says that it failed, and sends only once while it runs', () => {
    const onSubmit = vi.fn()
    const { rerender } = render(dialog({ failed: true, onSubmit }))
    expect(screen.getByRole('alert').textContent).toBe(t.submitFailed)
    rerender(dialog({ sending: true, failed: true, onSubmit }))
    expect(screen.queryByRole('alert')).toBeNull()
    press(messages.ui.pending)
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
