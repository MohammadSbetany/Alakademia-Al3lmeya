'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'
import { Link } from './Link'

export type MenuAction = {
  label: string
  /** Stands apart at the end, in the color of danger. It must still ask before it changes something */
  danger?: boolean
} & ({ href: string } | { onSelect: () => void })

type Props = {
  children: string
  /** For screen readers, when the page has several menus. Starts with the visible words */
  label: string
  actions: MenuAction[]
}

/** Between the button and the list: mt-1 and mb-1 */
const GAP_PX = 4
const ITEM =
  'relative flex min-h-11 w-full cursor-pointer items-center rounded-lg px-4 py-1 text-start font-bold hover:bg-tint focus:z-10 focus:bg-tint'

/**
 * A button that opens a list of actions: the "menu button" of the WAI-ARIA patterns. Arrows, Home, End and a first letter move
 * in the list. Escape closes it, and Tab goes on from the button. A dialog that an action opens goes back to the button
 */
export function ActionMenu({ children, label, actions }: Props) {
  const [open, setOpen] = useState<'first' | 'last' | null>(null)
  const [up, setUp] = useState(false)
  const [atStart, setAtStart] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()
  const items = () => [...menu.current!.querySelectorAll<HTMLElement>('[role=menuitem]')]

  function show(at: 'first' | 'last') {
    setUp(false)
    setAtStart(false)
    setOpen(at)
  }

  // Before the browser paints, so nobody sees the list jump. It stands below the button here
  useLayoutEffect(() => {
    if (!open) return
    const place = trigger.current!.getBoundingClientRect()
    const height = menu.current!.offsetHeight + GAP_PX
    // On a phone the bar of links covers the end of the window
    const bar = document.querySelector('[data-bottom-nav]')?.getBoundingClientRect().top ?? 0
    const end = bar > place.bottom ? bar : window.innerHeight
    if (place.bottom + height > end) {
      if (place.top >= height) setUp(true)
      // With very large text the list fits on neither side
      else menu.current!.scrollIntoView({ block: 'nearest' })
    }
    // It ends where the button ends, so a button at the start of the window would push it out
    const { left, right } = menu.current!.getBoundingClientRect()
    if (left < 0 || right > document.documentElement.clientWidth) setAtStart(true)
    items().at(open === 'first' ? 0 : -1)?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(null)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  function close() {
    // First: a dialog that opens now remembers where the focus is, and Tab goes on from here
    trigger.current?.focus()
    setOpen(null)
  }

  function onTriggerKey(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    show(event.key === 'ArrowDown' ? 'first' : 'last')
  }

  function onMenuKey(event: KeyboardEvent) {
    // Also Option+Tab, the Tab of Safari
    if (event.key === 'Tab') return close()
    if (event.ctrlKey || event.altKey || event.metaKey) return
    const all = items()
    const now = all.indexOf(document.activeElement as HTMLElement)
    const { key } = event
    // Enter presses a link, but a space does not
    if (key === ' ' && all[now] instanceof HTMLAnchorElement) all[now].click()
    else if (key === 'Escape') close()
    else if (key === 'ArrowDown') all[(now + 1) % all.length].focus()
    else if (key === 'ArrowUp') all.at(now - 1)!.focus()
    else if (key === 'Home') all[0].focus()
    else if (key === 'End') all.at(-1)!.focus()
    else if (key.length === 1 && key !== ' ') {
      [...all.slice(now + 1), ...all.slice(0, now + 1)].find((item) => item.textContent!.startsWith(key))?.focus()
    } else return
    event.preventDefault()
  }

  const itemOf = (action: MenuAction) =>
    'href' in action ? (
      <Link key={action.label} role="menuitem" tabIndex={-1} href={action.href} onClick={close} className={ITEM}>
        {action.label}
      </Link>
    ) : (
      <button
        key={action.label}
        type="button"
        role="menuitem"
        tabIndex={-1}
        onClick={() => {
          close()
          action.onSelect()
        }}
        className={`${ITEM} ${action.danger ? 'text-danger' : ''}`}
      >
        {action.label}
      </button>
    )
  const normal = actions.filter(({ danger }) => !danger)
  const dangerous = actions.filter(({ danger }) => danger)

  return (
    <div
      ref={root}
      // For example a screen reader that goes on to the text after the list
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(null)
      }}
      className="relative w-fit"
    >
      <Button
        ref={trigger}
        id={id}
        variant="secondary"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-controls={open ? `${id}-menu` : undefined}
        onClick={() => (open ? setOpen(null) : show('first'))}
        onKeyDown={onTriggerKey}
      >
        {children}
        <Icon name="down" className="size-4" />
      </Button>
      {open && (
        <div
          ref={menu}
          id={`${id}-menu`}
          role="menu"
          aria-labelledby={id}
          onKeyDown={onMenuKey}
          className={`absolute z-10 w-max min-w-full max-w-[calc(100vw-4rem)] rounded-xl border border-field-border bg-surface p-2 shadow-lg ${
            up ? 'bottom-full mb-1' : 'top-full mt-1'
          } ${atStart ? 'start-0' : 'end-0'}`}
        >
          {normal.map(itemOf)}
          {normal.length > 0 && dangerous.length > 0 && <div role="separator" className="my-2 border-t border-line" />}
          {dangerous.map(itemOf)}
        </div>
      )}
    </div>
  )
}
