// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SaveBar } from '@/components/bulk-save/SaveBar'
import { messages } from '@/lib/i18n'

afterEach(cleanup)
const save = vi.fn()
const bar = (pending = false, children?: React.ReactNode) =>
  render(<SaveBar totals="totals" label="save" pending={pending} onSave={save}>{children}</SaveBar>)
/** The first one. The button has its own for the pending text */
const area = () => screen.getAllByRole('status')[0]

describe('SaveBar', () => {
  it('shows the totals and the button, and saves with one tap', () => {
    bar()
    expect(screen.getByText('totals')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'save' }))
    expect(save).toHaveBeenCalledOnce()
  })

  it('leaves the focus in the field until the click, so an error text of the field cannot move the button away', () => {
    bar()
    const button = screen.getByRole('button', { name: 'save' })
    expect(fireEvent.mouseDown(button)).toBe(false) // The browser does not move the focus
    fireEvent.click(button)
    expect(document.activeElement).toBe(button)
  })

  it('tells screen readers the messages: the area exists before the text comes', () => {
    const page = bar()
    const before = area()
    expect(before.textContent).toBe('')
    page.rerender(<SaveBar totals="totals" label="save" pending={false} onSave={save}><p>saved</p></SaveBar>)
    expect(area()).toBe(before)
    expect(within(before).getByText('saved')).toBeTruthy()
  })

  it('shows the pending text and takes no second tap', () => {
    save.mockReset()
    bar(true)
    const button = screen.getByRole('button')
    expect(button.textContent).toBe(messages.ui.pending)
    fireEvent.click(button)
    expect(save).not.toHaveBeenCalled()
  })

  it('scrolls long messages, so the button stays visible', () => {
    bar(false, <ul>{Array.from({ length: 50 }, (_, i) => <li key={i}>{i}</li>)}</ul>)
    expect(area().className).toContain('max-h-40')
    expect(area().className).toContain('overflow-y-auto')
    expect(area().contains(screen.getByRole('button'))).toBe(false)
  })

  it('stays above the links at the bottom of a phone', () => {
    const { container } = bar()
    expect((container.firstChild as HTMLElement).className).toContain('sticky bottom-(--bottom-nav-height)')
    // For no bar, for the bar of a phone, and for very large text, where the bar is not fixed
    expect(readFileSync('src/app/globals.css', 'utf8').match(/--bottom-nav-height: /g)).toHaveLength(3)
  })
})
