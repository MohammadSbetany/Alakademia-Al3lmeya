// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { messages } from '@/lib/i18n'

// fireEvent.click() gives no focus, as a tap in Safari
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
afterEach(cleanup)

function Page() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>open</Button>
      <ConfirmDialog open={open} title="title" description="text" confirmLabel="yes" pending={false} onClose={() => setOpen(false)} />
    </>
  )
}

describe('the focus of a tapped button', () => {
  it('is on the button, and a closed dialog goes back to it', () => {
    render(<Page />)
    const opener = screen.getByRole('button', { name: 'open' })
    fireEvent.click(opener, { detail: 1 })
    const cancel = screen.getByRole('button', { name: messages.ui.cancel })
    expect(document.activeElement).toBe(cancel)
    fireEvent.click(cancel, { detail: 1 })
    expect(document.activeElement).toBe(opener)
  })

  it('also after a click of a screen reader, which can come without a pointer', () => {
    render(<Button>open</Button>)
    fireEvent.click(screen.getByRole('button'), { detail: 0 })
    expect(document.activeElement).toBe(screen.getByRole('button'))
  })

  it('stays in the field when Enter sends the form', () => {
    render(<form onSubmit={(event) => event.preventDefault()}><input aria-label="field" /><Button type="submit">send</Button></form>)
    const field = screen.getByRole('textbox')
    field.focus()
    fireEvent.click(screen.getByRole('button'), { detail: 0 })
    expect(document.activeElement).toBe(field)
  })
})
