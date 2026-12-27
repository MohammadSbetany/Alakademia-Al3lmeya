'use client'

import { useEffect } from 'react'
import { messages } from '@/lib/i18n'

// How many parts of the open page hold choices that are not saved
let guarding = 0

/** The session is over: nothing can be saved any more, and the page must go without a question */
let stopped = false
export const stopGuarding = () => { stopped = true }

/** For a button on the same page that would remove such a part. True: nothing is lost, or the user agrees */
export const mayLose = (question: string) => guarding === 0 || window.confirm(question)

/** Asks before the page is left, where the browser allows it (7.12) */
export function useLeaveGuard(active: boolean, question: string = messages.bulk.new.leave) {
  useEffect(() => {
    if (!active) return
    guarding++
    const stays = () => !window.confirm(question)
    const askBefore = (event: Event) => {
      if (!stays()) return
      event.preventDefault()
      event.stopPropagation()
    }

    // Closing, reloading and other sites: the browser shows its own text
    const onUnload = (event: BeforeUnloadEvent) => { if (!stopped) event.preventDefault() }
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
      guarding--
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('submit', onSubmit, true)
      navigation?.removeEventListener('navigate', onNavigate)
    }
  }, [active, question])
}
