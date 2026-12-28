'use client'

import { useEffect, useRef } from 'react'

/** For a message that takes the place of a form: the form had the focus, so the message gets it and is read */
export function DoneMessage({ children }: { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <p ref={ref} tabIndex={-1} role="status" className="font-bold text-primary">
      {children}
    </p>
  )
}
