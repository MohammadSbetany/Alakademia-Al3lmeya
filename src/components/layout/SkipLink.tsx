'use client'

import type { MouseEvent } from 'react'
import { messages } from '@/lib/i18n'

/** The first stop of Tab on every page with the menu: goes past the menu. It shows only while it has the focus */
export function SkipLink() {
  function skip(event: MouseEvent) {
    event.preventDefault()
    const main = document.querySelector('main')
    if (!main) return
    main.tabIndex = -1
    main.focus()
    // Without it, a click on a text of the page would put the focus there
    main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true })
  }

  return (
    <a
      href="#main"
      onClick={skip}
      className="fixed start-0 top-0 z-30 inline-flex min-h-11 -translate-y-full items-center bg-surface px-4 font-bold text-primary underline underline-offset-4 focus:translate-y-0"
    >
      {messages.navigation.skip}
    </a>
  )
}
