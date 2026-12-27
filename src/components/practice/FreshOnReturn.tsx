'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

const shown = new Set<string>()

/**
 * The back button shows the page as it was, from the memory of the browser: answered counts, choices and buttons of
 * before. This loads it again. `stamp` is new with every answer of the server, so a known one comes from the memory
 */
export function FreshOnReturn({ stamp }: { stamp: string }) {
  const router = useRouter()
  useEffect(() => {
    if (shown.has(stamp)) router.refresh()
    else shown.add(stamp)
  }, [stamp, router])
  useEffect(() => {
    const comeBack = (event: PageTransitionEvent) => { if (event.persisted) location.reload() }
    window.addEventListener('pageshow', comeBack)
    return () => window.removeEventListener('pageshow', comeBack)
  }, [])
  return null
}
