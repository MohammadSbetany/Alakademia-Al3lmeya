'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { SESSION_CHANNEL } from '@/components/books/session'
import { messages } from '@/lib/i18n'

const EVERY_MS = 30_000
// The other tab needs a moment to end the session
const AFTER_LOGOUT_MS = 1000

/** One for each page (5.3). Asks for the marks of the shown exams, and loads the page again when one is different */
export function ResultsWatch({ marks, classId }: { marks: Record<string, string>; classId?: string }) {
  const router = useRouter(), shown = useRef(marks)
  useEffect(() => { shown.current = marks })

  useEffect(() => {
    let running = false, stopped = false, logout: ReturnType<typeof setTimeout> | undefined
    async function check() {
      const ids = Object.keys(shown.current)
      if (running || ids.length === 0) return
      running = true
      try {
        const query = new URLSearchParams([...ids.map((id) => ['exam', id]), ...(classId ? [['class', classId]] : [])])
        const response = await fetch(`/api/ready-results/marks?${query}`, { cache: 'no-store' })
        if (stopped) return
        if (response.redirected) return location.replace(response.url) // Logged out, or no admin any more
        if (!response.ok) return
        const now = (await response.json()) as Record<string, string>
        if (!stopped && ids.some((id) => now[id] !== shown.current[id])) router.refresh()
      } catch {
        // No connection: the page stays, and the next try comes soon
      } finally {
        running = false
      }
    }
    const visible = () => document.visibilityState === 'visible' && void check()
    const back = (event: PageTransitionEvent) => event.persisted && void check()
    const timer = setInterval(visible, EVERY_MS)
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SESSION_CHANNEL)
    if (channel) channel.onmessage = () => (logout = setTimeout(check, AFTER_LOGOUT_MS))
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('pageshow', back)
    return () => {
      stopped = true
      clearInterval(timer)
      clearTimeout(logout)
      channel?.close()
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('pageshow', back)
    }
  }, [classId, router])
  return null
}

/** In every exam: says that its message or file was replaced while the page is open */
export function ReplacedNote({ mark }: { mark: string }) {
  const [first] = useState(mark)
  // Always there, so that a screen reader reads the text when it appears
  return <p role="status" className="rounded-lg border border-line bg-tint p-3 font-bold empty:hidden">{mark === first ? '' : messages.readyResults.replaced}</p>
}
