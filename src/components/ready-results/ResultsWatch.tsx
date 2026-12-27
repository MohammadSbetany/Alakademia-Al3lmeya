'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { reloadPage, replacePage } from '@/components/books/navigate'
import { SESSION_CHANNEL } from '@/components/books/session'
import { messages } from '@/lib/i18n'

const EVERY_MS = 30_000
// The other tab needs a moment to end the session
const AFTER_LOGOUT_MS = 1000
// A request without an end would stop all later ones
const TIMEOUT_MS = 20_000

/** What this tab has already shown. The back button can bring it again from the memory of the browser, so it is checked at once */
const known = new Set<string>()

type Props = {
  /** The mark of each exam on the page */
  marks: Record<string, string>
  /** The class of the filter: the marks are only about its message */
  classId?: string
  /** What shows names or answers */
  children: ReactNode
}

/**
 * Keeps the page current (5.3): asks for the marks of its exams, and loads the page again when one is different.
 * `children` disappear when the session has ended and when the page is left, so the back button brings nothing back (6.6)
 */
export function ResultsWatch({ marks, classId, children }: Props) {
  const router = useRouter()
  const [hidden, setHidden] = useState(false)
  const shown = useRef(marks)
  const checkNow = useRef(() => {})
  useEffect(() => { shown.current = marks })

  useEffect(() => {
    const stop = new AbortController()
    let running = false
    let again = false
    let logout: ReturnType<typeof setTimeout> | undefined

    async function ask() {
      const ids = Object.keys(shown.current)
      if (ids.length === 0) return
      const query = new URLSearchParams([...ids.map((id) => ['exam', id]), ...(classId ? [['class', classId]] : [])])
      const response = await fetch(`/api/ready-results/marks?${query}`, {
        cache: 'no-store',
        signal: AbortSignal.any ? AbortSignal.any([stop.signal, AbortSignal.timeout(TIMEOUT_MS)]) : stop.signal,
      })
      if (response.redirected) {
        // Logged out, or no admin any more
        setHidden(true)
        return replacePage(response.url)
      }
      if (!response.ok) return
      const now = (await response.json()) as Record<string, string>
      // An exam that is not ready any more has no mark. The page can show other exams by now
      if (ids.some((id) => id in shown.current && now[id] !== shown.current[id])) router.refresh()
    }

    /** One request at a time. What happens during one, for example a logout, needs another one after it */
    async function check() {
      again = true
      if (running) return
      running = true
      while (again && !stop.signal.aborted) {
        again = false
        await ask().catch(() => {}) // No connection: the page stays, and the next try comes soon
      }
      running = false
    }
    checkNow.current = () => void check()

    const visible = () => { if (document.visibilityState === 'visible') void check() }
    const leave = () => flushSync(() => setHidden(true))
    const comeBack = (event: PageTransitionEvent) => { if (event.persisted) reloadPage() }
    const interval = setInterval(visible, EVERY_MS)
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SESSION_CHANNEL)
    if (channel) channel.onmessage = () => { logout = setTimeout(check, AFTER_LOGOUT_MS) }
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', comeBack)
    return () => {
      stop.abort()
      clearInterval(interval)
      clearTimeout(logout)
      channel?.close()
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', comeBack)
    }
  }, [classId, router])

  const content = JSON.stringify([classId, marks])
  useEffect(() => {
    if (known.has(content)) checkNow.current()
    known.add(content)
  }, [content])

  return hidden ? null : children
}

/** In every exam: says that something of it was replaced while the page is open (5.3) */
export function ReplacedNote({ mark }: { mark: string }) {
  const [first] = useState(mark)
  // Always there, so that a screen reader reads the text when it appears
  return (
    <div role="status" className="empty:-mb-4">
      {mark !== first && <p className="rounded-lg border border-line bg-tint p-3 font-bold">{messages.readyResults.replaced}</p>}
    </div>
  )
}
