'use client'

import { useEffect } from 'react'
import { messages } from '@/lib/i18n'

/** Asks before the page is left, where the browser allows it (7.12) */
export function useLeaveGuard(active: boolean, question: string = messages.bulk.new.leave) {
  useEffect(() => {
    if (!active) return
    const stays = () => !window.confirm(question)
    const askBefore = (event: Event) => {
      if (!stays()) return
      event.preventDefault()
      event.stopPropagation()
    }

    // Closing, reloading and other sites: the browser shows its own text
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    // Before next/link sees the click, so no link needs to know about this
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.('a[href]')
      if (!link || link.getAttribute('target') || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (link.getAttribute('href')!.startsWith('#')) return // A place on this page
      askBefore(event)
    }
    // Logging out
    const onSubmit = (event: SubmitEvent) => askBefore(event)
    // The back button of the phone, in browsers with the Navigation API
    const onNavigate = (event: NavigateEvent) => {
      if (event.navigationType === 'traverse' && event.cancelable && stays()) event.preventDefault()
    }
    const navigation = 'navigation' in window ? window.navigation : null
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('click', onClick, true)
    document.addEventListener('submit', onSubmit, true)
    navigation?.addEventListener('navigate', onNavigate)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('submit', onSubmit, true)
      navigation?.removeEventListener('navigate', onNavigate)
    }
  }, [active, question])
}
