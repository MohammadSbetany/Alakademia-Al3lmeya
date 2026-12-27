'use client'

import { useEffect, useRef } from 'react'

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
