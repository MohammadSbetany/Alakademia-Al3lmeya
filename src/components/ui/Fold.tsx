'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'

type Props = {
  /** Only at the start. Later it stays as the person left it, also when the page comes again after a change */
  open?: boolean
  /** Always visible, so it says what is inside */
  summary: ReactNode
  children: ReactNode
  className?: string
}

/** A part of a long page that can be closed. A link to something inside (#id) opens it, and paper has all of it */
export function Fold({ open = false, summary, children, className = '' }: Props) {
  const ref = useRef<HTMLDetailsElement>(null)
  const [start] = useState(open)

  useEffect(() => {
    const details = ref.current!
    const showTarget = () => {
      const target = document.getElementById(location.hash.slice(1))
      if (!target || !details.contains(target)) return
      details.open = true
      target.scrollIntoView()
      // The next Tab goes on from here. Only for this moment: a later click must not take the focus
      target.tabIndex = -1
      target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true })
      target.focus({ preventScroll: true })
    }
    let closed = false
    const beforePrint = () => {
      closed = !details.open
      details.open = true
    }
    const afterPrint = () => {
      if (closed) details.open = false
      closed = false
    }
    showTarget()
    window.addEventListener('hashchange', showTarget)
    window.addEventListener('beforeprint', beforePrint)
    window.addEventListener('afterprint', afterPrint)
    return () => {
      window.removeEventListener('hashchange', showTarget)
      window.removeEventListener('beforeprint', beforePrint)
      window.removeEventListener('afterprint', afterPrint)
    }
  }, [])

  return (
    <details ref={ref} open={start} className={className}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1">{summary}</div>
        <Icon name="down" className="size-6 text-primary [details[open]>summary>&]:rotate-180 print:hidden" />
      </summary>
      {children}
    </details>
  )
}
