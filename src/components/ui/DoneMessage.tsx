'use client'

import { useLayoutEffect, useRef } from 'react'

/** For a message that takes the place of a form: the form had the focus, so the message gets it and is read.
 *  Together with the message, not in a later effect: until then the focus would be at the start of the page */
export function DoneMessage({ children }: { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => ref.current?.focus(), [])
  return (
    <p ref={ref} tabIndex={-1} role="status" className="font-bold text-primary">
      {children}
    </p>
  )
}
