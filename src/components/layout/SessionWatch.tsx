'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { replacePage } from '@/components/books/navigate'
import { useSessionMessage } from '@/components/books/session'
import { stopGuarding } from '@/components/bulk-save/use-leave-guard'
import { Button } from '@/components/ui/Button'
import { messages } from '@/lib/i18n'

const TIMEOUT_MS = 10_000
const RETRY_MS = [2_000, 5_000, 15_000, 60_000]
/** A quick answer shows no text, so the back button does not flicker */
const TEXT_AFTER_MS = 500

/** What this tab has already shown. The router keeps visited pages for the back button, and brings one without asking */
const shown = new Set<string>()

type Answer = 'mine' | 'over' | 'other' | 'unknown'

/** Only a clear answer of the site ends a page. No network, the request limit and an error say nothing about the session */
async function askServer(userId: string): Promise<Answer> {
  try {
    const response = await fetch('/api/session', { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (response.redirected && new URL(response.url).pathname === '/login') return 'over'
    if (!response.ok) return 'unknown'
    const { user } = await response.json()
    if (typeof user !== 'string') return 'unknown'
    return user === userId ? 'mine' : 'other'
  } catch {
    return 'unknown'
  }
}

/** With the message that the session is over. From the page of an exam, the login returns to it (exam-taking 17.4) */
function loginAddress(): string {
  const exam = /^\/exams\/([^/]+)/.exec(location.pathname)?.[1]
  return `/login?expired=1${exam ? `&exam=${exam}` : ''}`
}

type Props = {
  /** New with every answer of the server, so a known one comes from the memory of the router */
  stamp: string
  /** Whose page this is */
  userId: string
}

/**
 * One place for all pages with a login (foundation-auth, Logout Flow). An open page asks after a logout or login in
 * another tab, and when its tab is shown again. A page that comes back from a memory is covered until the answer is
 * there. It stays in the document, so typed text is not lost when the answer is "still yours".
 */
export function SessionWatch({ stamp, userId }: Props) {
  const [text, setText] = useState<'wait' | 'failed' | null>(null)
  const ask = useRef(() => {})

  // Before the browser paints
  useLayoutEffect(() => {
    const root = document.documentElement
    let newest = 0
    let failures = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    let slow: ReturnType<typeof setTimeout> | undefined
    const cover = () => { root.dataset.covered = '' }
    const isCovered = () => 'covered' in root.dataset

    async function check() {
      const number = ++newest
      clearTimeout(retry)
      clearTimeout(slow)
      if (isCovered()) slow = setTimeout(() => setText('wait'), TEXT_AFTER_MS)
      const answer = await askServer(userId)
      if (number !== newest) return // Another question came later, or the page is gone
      clearTimeout(slow)
      if (answer === 'unknown') {
        if (isCovered()) setText('failed')
        retry = setTimeout(check, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)])
        return
      }
      failures = 0
      if (answer === 'mine') {
        delete root.dataset.covered
        setText(null)
        return
      }
      // Nothing can be saved any more, so unsaved work does not hold the page
      cover()
      stopGuarding()
      replacePage(answer === 'over' ? loginAddress() : '/') // The start page leads to the dashboard of the new person
    }
    ask.current = () => void check()

    const leave = () => cover() // The browser may keep the page as it is now
    const comeBack = () => { if (isCovered()) void check() }
    const visible = () => { if (document.visibilityState === 'visible') void check() }
    const online = () => { if (failures > 0) void check() }
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', comeBack)
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', visible)

    if (shown.has(stamp)) {
      cover()
      void check()
    }
    // Later, because React runs an effect twice in development
    const remember = setTimeout(() => shown.add(stamp))

    return () => {
      newest = -1
      clearTimeout(remember)
      clearTimeout(retry)
      clearTimeout(slow)
      delete root.dataset.covered
      setText(null)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', comeBack)
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [stamp, userId])

  useSessionMessage(() => ask.current())

  // globals.css hides everything else
  return text && (
    <div data-cover className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-page p-6 text-center">
      <p role="status">{text === 'wait' ? messages.session.checking : messages.session.unknown}</p>
      {text === 'failed' && <Button onClick={() => ask.current()}>{messages.session.retry}</Button>}
    </div>
  )
}
