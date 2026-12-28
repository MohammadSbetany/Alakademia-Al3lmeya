'use client'

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

/**
 * For a button that opens a form in its own place: after the form closed, the keyboard is at the button again, and not
 * at the start of the page. Give `ref` to the button, and call `back` when the form closes.
 */
export function useFocusBack(open: boolean) {
  const ref = useRef<HTMLButtonElement>(null)
  const wanted = useRef(false)
  useEffect(() => {
    if (open || !wanted.current) return
    wanted.current = false
    ref.current?.focus()
  }, [open])
  return { ref, back: () => { wanted.current = true } }
}

/**
 * For the button with the focus that goes away, for example "leave" after the student left. The browser would put the
 * keyboard at the start of the page. Now it is at the nearest part of the page that is still there: the next Tab goes to
 * its first button. Call it before the button is gone. `path`: where the page was. A new page starts at its own top.
 */
export function focusNearby(gone: Element, path: string) {
  const around: HTMLElement[] = []
  for (let at = gone.parentElement; at && at !== document.body; at = at.tagName === 'MAIN' ? null : at.parentElement) around.push(at)
  // After React has changed the whole page. What moves the focus itself, for example a dialog, comes first
  queueMicrotask(() => {
    const now = document.activeElement
    if (location.pathname !== path || (now !== document.body && !(now === gone && gone.matches(':disabled')))) return
    for (const place of around) {
      if (!place.isConnected || place.closest('dialog:not([open])')) continue
      const added = !place.hasAttribute('tabindex')
      if (added) place.tabIndex = -1
      place.focus({ preventScroll: true })
      const found = document.activeElement === place
      if (added && found) place.addEventListener('blur', () => place.removeAttribute('tabindex'), { once: true })
      else if (added) place.removeAttribute('tabindex')
      if (found) return
    }
  })
}

/** Every Button and the "previous" and "next" of a list use it: the focus stays near when the button is removed or becomes disabled */
export function useFocusNearby(ref: RefObject<HTMLElement | null>, disabled = false) {
  useLayoutEffect(() => {
    const button = ref.current!
    const path = location.pathname
    // Runs while the button is still on the page
    return () => {
      if (document.activeElement === button) focusNearby(button, path)
    }
  }, [ref])
  useLayoutEffect(() => {
    if (disabled && document.activeElement === ref.current) focusNearby(ref.current!, location.pathname)
  }, [ref, disabled])
}
