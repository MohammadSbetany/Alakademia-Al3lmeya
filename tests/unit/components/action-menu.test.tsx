// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionMenu } from '@/components/ui/ActionMenu'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const chosen = vi.fn()
beforeEach(() => {
  chosen.mockClear()
  render(
    <>
      <ActionMenu
        label="Actions: Ali"
        actions={[
          { label: 'Remove', danger: true, onSelect: () => chosen('remove') },
          { label: 'Move', href: '#move' },
          { label: 'Undo', onSelect: () => chosen('undo') },
        ]}
      >
        Actions
      </ActionMenu>
      <button>After</button>
    </>
  )
})
afterEach(cleanup)

const trigger = () => screen.getByRole('button', { name: 'Actions: Ali' })
const item = (name: string) => screen.getByRole('menuitem', { name })
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key })
const isClosed = () => expect(screen.queryByRole('menu')).toBeNull()

describe('the menu of actions', () => {
  it('tells what it is, and whether it is open', () => {
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    isClosed()
    fireEvent.click(trigger())
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    const menu = screen.getByRole('menu', { name: 'Actions: Ali' })
    expect(trigger().getAttribute('aria-controls')).toBe(menu.id)
    expect(document.activeElement).toBe(item('Move'))
    fireEvent.click(trigger())
    isClosed()
  })

  it('puts the dangerous actions apart at the end', () => {
    fireEvent.click(trigger())
    const parts = [...screen.getByRole('menu').children].map((part) => part.textContent || part.getAttribute('role'))
    expect(parts).toEqual(['Move', 'Undo', 'separator', 'Remove'])
    expect(item('Remove').className).toContain('text-danger')
    expect(item('Undo').className).not.toContain('text-danger')
  })

  it('moves with the arrows around the ends, with Home and End, and with a letter', () => {
    trigger().focus()
    press('ArrowDown')
    for (const [key, name] of [
      ['ArrowDown', 'Undo'], ['ArrowDown', 'Remove'], ['ArrowDown', 'Move'], ['ArrowUp', 'Remove'], ['Home', 'Move'], ['End', 'Remove'],
      ['U', 'Undo'], ['x', 'Undo'],
    ]) {
      press(key)
      expect(document.activeElement).toBe(item(name))
    }
  })

  it('opens at the last action with the arrow up', () => {
    trigger().focus()
    press('ArrowUp')
    expect(document.activeElement).toBe(item('Remove'))
  })

  it.each(['Escape', 'Tab'])('closes with %s, with the focus on the button', (key) => {
    fireEvent.click(trigger())
    press(key)
    isClosed()
    expect(document.activeElement).toBe(trigger())
    expect(chosen).not.toHaveBeenCalled()
  })

  it('lets Tab go on, and stops Escape and the arrows', () => {
    fireEvent.click(trigger())
    expect(press('ArrowDown')).toBe(false) // False: the browser does not scroll
    expect(press('Escape')).toBe(false)
    fireEvent.click(trigger())
    expect(press('Tab')).toBe(true)
  })

  it('runs an action once, after it closed, from the button', () => {
    chosen.mockImplementation(() => expect(document.activeElement).toBe(trigger()))
    fireEvent.click(trigger())
    fireEvent.click(item('Undo'))
    expect(chosen.mock.calls).toEqual([['undo']])
    isClosed()
  })

  it('follows a link with a space too', () => {
    fireEvent.click(trigger())
    const clicked = vi.fn((event: Event) => event.preventDefault())
    item('Move').addEventListener('click', clicked)
    press(' ')
    expect(clicked).toHaveBeenCalledOnce()
  })

  // [top of the button, whether it opens upward, how often the screen moves]. The list has 300 px, the window 768
  it.each([[100, false, 0], [418, false, 0], [430, true, 0]])('opens where it fits: button at %i', (top, up, scrolls) => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300)
    vi.spyOn(trigger(), 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 46 } as DOMRect)
    fireEvent.click(trigger())
    expect(screen.getByRole('menu').className.includes('bottom-full')).toBe(up)
    expect(scroll).toHaveBeenCalledTimes(scrolls)
    vi.restoreAllMocks()
  })

  it('moves the screen when it fits on neither side', () => {
    const scroll = vi.fn()
    HTMLElement.prototype.scrollIntoView = scroll
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(700)
    vi.spyOn(trigger(), 'getBoundingClientRect').mockReturnValue({ top: 300, bottom: 346 } as DOMRect)
    fireEvent.click(trigger())
    expect(screen.getByRole('menu').className).toContain('top-full')
    expect(scroll).toHaveBeenCalledOnce()
    vi.restoreAllMocks()
  })

  it('closes with a press outside, and when the focus goes elsewhere', () => {
    fireEvent.click(trigger())
    fireEvent.pointerDown(item('Move'))
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.pointerDown(document.body)
    isClosed()
    fireEvent.click(trigger())
    fireEvent.blur(item('Move'), { relatedTarget: screen.getByRole('button', { name: 'After' }) })
    isClosed()
  })
})
