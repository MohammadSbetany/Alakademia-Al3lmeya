// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Input } from '@/components/ui/Input'
import { Pagination, visiblePages } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { messages } from '@/lib/i18n'

// Tells React that these are tests
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// jsdom has no showModal or close. Focus trapping and the Escape key itself need a real browser.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
})

afterEach(cleanup)

const button = (name: string) => screen.getByRole('button', { name })

describe('Button', () => {
  it('does not submit a form unless asked to', () => {
    render(<Button>go</Button>)
    expect(button('go').getAttribute('type')).toBe('button')
  })

  it('ignores clicks while pending, keeps the focus and says it is busy', () => {
    const onClick = vi.fn()
    const onSubmit = vi.fn((event) => event.preventDefault())
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" pending onClick={onClick}>
          go
        </Button>
      </form>
    )
    const pending = button(messages.ui.pending)
    pending.focus()
    fireEvent.click(pending)
    expect(onClick).not.toHaveBeenCalled()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(pending)
    expect(pending.getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('status').textContent).toBe(messages.ui.pending)
  })

  it('submits a form action once when clicked twice, with no help from the caller', async () => {
    let finish = () => {}
    const action = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    render(
      <form action={action}>
        <Button type="submit">go</Button>
      </form>
    )
    fireEvent.click(button('go'))
    const busy = await screen.findByRole('button', { name: messages.ui.pending })
    fireEvent.click(busy)
    finish()
    await waitFor(() => expect(button('go')).toBeTruthy())
    expect(action).toHaveBeenCalledTimes(1)
  })

  it('cannot be clicked when disabled', () => {
    const onClick = vi.fn()
    render(
      <Button disabled onClick={onClick}>
        go
      </Button>
    )
    fireEvent.click(button('go'))
    expect(onClick).not.toHaveBeenCalled()
  })
})

describe('Input', () => {
  it('links the label to the input', () => {
    render(<Input label="name" name="name" />)
    expect(screen.getByLabelText('name').getAttribute('name')).toBe('name')
  })

  it('gives two inputs different ids', () => {
    render(
      <>
        <Input label="first" />
        <Input label="second" />
      </>
    )
    expect(screen.getByLabelText('first').id).not.toBe(screen.getByLabelText('second').id)
  })

  it('announces its error and links it to the input', () => {
    render(<Input label="name" error="wrong" />)
    const input = screen.getByLabelText('name')
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('wrong')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toBe(alert.id)
  })

  it('links a hint to the input, also together with an error', () => {
    const { rerender } = render(<Input label="name" hint="short" />)
    const described = () =>
      screen.getByLabelText('name').getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent)
    expect(described()).toEqual(['short'])
    rerender(<Input label="name" hint="short" error="wrong" />)
    expect(described()).toEqual(['short', 'wrong'])
  })

  it('has no error attributes without an error', () => {
    render(<Input label="name" />)
    const input = screen.getByLabelText('name')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(input.hasAttribute('aria-invalid')).toBe(false)
    expect(input.hasAttribute('aria-describedby')).toBe(false)
  })

  it('marks a required field in words, without the browser popup', () => {
    render(<Input label="name" required />)
    const input = screen.getByRole('textbox')
    expect(screen.getByLabelText(`name (${messages.ui.required})`)).toBe(input)
    expect(input.getAttribute('aria-required')).toBe('true')
    expect(input.hasAttribute('required')).toBe(false)
  })

  it.each([
    ['phone', 'tel', 'tel', 'tel'],
    ['idNumber', 'text', 'numeric', 'off'],
  ] as const)('types a %s left to right with the right keyboard', (kind, type, mode, complete) => {
    const { container } = render(<Input label="field" kind={kind} error="wrong" />)
    const input = screen.getByLabelText('field')
    expect(input.getAttribute('dir')).toBe('ltr')
    expect(input.getAttribute('type')).toBe(type)
    expect(input.getAttribute('inputmode')).toBe(mode)
    expect(input.getAttribute('autocomplete')).toBe(complete)
    // The label and error stay right to left
    expect(container.querySelectorAll('[dir]')).toHaveLength(1)
  })

  it('lets the caller choose the autocomplete value', () => {
    render(<Input label="field" kind="phone" autoComplete="username" />)
    expect(screen.getByLabelText('field').getAttribute('autocomplete')).toBe('username')
  })
})

describe('Select', () => {
  it('links the label and the error, and marks a required field in words', () => {
    render(<Select label="role" required error="wrong" options={[{ value: 'a', label: 'A' }]} />)
    const select = screen.getByLabelText(`role (${messages.ui.required})`)
    expect(select.getAttribute('aria-required')).toBe('true')
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect(select.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id)
    expect(screen.getByRole('option').textContent).toBe('A')
  })
})

describe('Pagination', () => {
  it.each([
    [1, 1, [1]],
    [1, 3, [1, 2, 3]],
    [1, 9, [1, 2, null, 9]],
    [5, 9, [1, null, 4, 5, 6, null, 9]],
    [9, 9, [1, null, 8, 9]],
  ])('on page %i of %i it lists %j', (page, pages, shown) => {
    expect(visiblePages(page, pages)).toEqual(shown)
  })

  it('links the other pages and marks the open one', () => {
    render(<Pagination page={2} pages={3} href={(page) => `/list?page=${page}`} />)
    const links = screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])
    expect(links).toEqual([
      [messages.pagination.previous, '/list?page=1'],
      ['1', '/list?page=1'],
      ['2', '/list?page=2'],
      ['3', '/list?page=3'],
      [messages.pagination.next, '/list?page=3'],
    ])
    expect(screen.getByRole('link', { current: 'page' }).textContent).toBe('2')
  })

  it('keeps the keyboard at its links when "next" goes away on the last page', async () => {
    const at = (page: number) => <Pagination page={page} pages={3} href={(number) => `/list?page=${number}`} />
    const { rerender } = render(at(2))
    screen.getByRole('link', { name: messages.pagination.next }).focus()
    await act(async () => rerender(at(3)))
    expect(screen.queryByRole('link', { name: messages.pagination.next })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('navigation').querySelector('ul'))
  })

  it('is left out when there is only one page', () => {
    const { container } = render(<Pagination page={1} pages={1} href={String} />)
    expect(container.innerHTML).toBe('')
  })
})

describe('ErrorMessage', () => {
  it('is announced, and renders nothing without a text', () => {
    const { container, rerender } = render(<ErrorMessage />)
    expect(container.innerHTML).toBe('')
    rerender(<ErrorMessage>wrong</ErrorMessage>)
    expect(screen.getByRole('alert').textContent).toBe('wrong')
  })
})

describe('ConfirmDialog', () => {
  const onConfirm = vi.fn()
  const onClose = vi.fn()
  afterEach(() => vi.resetAllMocks())

  type State = { pending?: boolean; error?: string; result?: ReactNode }

  function Page({ pending = false, ...state }: State) {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button onClick={() => setOpen(true)}>opener</button>
        <ConfirmDialog
          open={open}
          title="title"
          description="description"
          confirmLabel="yes"
          pending={pending}
          {...state}
          onConfirm={onConfirm}
          onClose={() => {
            onClose()
            setOpen(false)
          }}
        />
      </>
    )
  }

  function openDialog(state: State = {}) {
    const view = render(<Page {...state} />)
    button('opener').focus()
    fireEvent.click(button('opener'))
    const dialog = screen.getByRole('dialog') as HTMLDialogElement
    return { dialog, update: (next: State) => view.rerender(<Page {...next} />) }
  }

  const escape = (dialog: HTMLElement) => fireEvent(dialog, new Event('cancel', { cancelable: true }))
  const textOf = (element: Element, attribute: string) =>
    document.getElementById(element.getAttribute(attribute)!)!.textContent

  it('is closed until asked for', () => {
    render(<Page />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('has a title and a description, and starts on cancel', () => {
    const { dialog } = openDialog()
    expect(textOf(dialog, 'aria-labelledby')).toBe('title')
    expect(textOf(dialog, 'aria-describedby')).toBe('description')
    expect(document.activeElement).toBe(button(messages.ui.cancel))
    expect(onConfirm).not.toHaveBeenCalled()
  })

  // Before the browser paints. In a later effect, one frame has the text in a dialog that is closed, and the keyboard is still outside
  it('is open, with the focus on cancel, before anything is painted, also when it replaces another dialog', () => {
    const painted: [string, string][] = []
    function Two() {
      const [step, setStep] = useState(0)
      useLayoutEffect(() => {
        const open = [...document.querySelectorAll('dialog')].filter((dialog) => dialog.open)
        const at = document.activeElement!
        painted.push([open.map((dialog) => dialog.querySelector('h2')?.textContent).join(), at === document.body ? '' : at.textContent])
      }, [step])
      return (
        <>
          <button onClick={() => setStep(1)}>opener</button>
          <ConfirmDialog open={step === 1} title="first" description="" confirmLabel="next" cancelLabel="back 1" pending={false} onConfirm={() => setStep(2)} onClose={onClose} />
          {step === 2 && <ConfirmDialog open title="second" description="" confirmLabel="next" cancelLabel="back 2" pending={false} onClose={() => setStep(3)} />}
        </>
      )
    }
    render(<Two />)
    button('opener').focus()
    fireEvent.click(button('opener'))
    fireEvent.click(button('next'))
    fireEvent.click(button('back 2'))
    expect(painted).toEqual([['', ''], ['first', 'back 1'], ['second', 'back 2'], ['', 'opener']])
  })

  it('confirms without closing itself', () => {
    const { dialog } = openDialog()
    fireEvent.click(button('yes'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(dialog.open).toBe(true)
  })

  it('cannot be confirmed twice', () => {
    const { update } = openDialog()
    onConfirm.mockImplementation(() => update({ pending: true }))
    fireEvent.click(button('yes'))
    fireEvent.click(button(messages.ui.pending))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the cancel button', () => fireEvent.click(button(messages.ui.cancel))],
    ['Escape', (dialog: HTMLElement) => escape(dialog)],
    ['the browser closing it', (dialog: HTMLElement) => (dialog as HTMLDialogElement).close()],
  ])('cancels with %s and returns the focus to the opener', async (_, cancel) => {
    const { dialog } = openDialog()
    cancel(dialog)
    await waitFor(() => expect(dialog.open).toBe(false))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(button('opener'))
  })

  it('stays open while pending', () => {
    const { dialog, update } = openDialog()
    update({ pending: true })
    escape(dialog)
    fireEvent.click(button(messages.ui.cancel))
    dialog.close()
    expect(onClose).not.toHaveBeenCalled()
    expect(dialog.open).toBe(true)
  })

  it('shows an error and can be tried again', () => {
    const { update } = openDialog()
    update({ error: 'failed' })
    expect(screen.getByRole('alert').textContent).toBe('failed')
    fireEvent.click(button('yes'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('shows its children between the description and the error', () => {
    render(
      <ConfirmDialog open title="title" description="description" confirmLabel="yes" pending={false} error="failed" onConfirm={onConfirm} onClose={onClose}>
        <span>question</span>
      </ConfirmDialog>
    )
    const text = screen.getByRole('dialog').textContent!
    const at = (part: string) => text.indexOf(part)
    expect(at('description')).toBeLessThan(at('question'))
    expect(at('question')).toBeLessThan(at('failed'))
  })
})

describe('source files', () => {
  it('use no left or right utility classes', () => {
    const src = join(import.meta.dirname, '../../../src')
    const physical =
      /(?<![\w-])-?(ml|mr|pl|pr|left|right|scroll-m[lr]|scroll-p[lr])-[\w[]|(?<![\w-])(text|float|clear)-(left|right)(?![\w-])|(?<![\w-])(border|rounded)-(l|r|tl|tr|bl|br)(?![a-z])/
    const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(tsx?|css)$/.test(file) && !file.startsWith('generated'))
      .filter((file) => physical.test(readFileSync(join(src, file), 'utf8')))
    expect(found).toEqual([])
  })
})
