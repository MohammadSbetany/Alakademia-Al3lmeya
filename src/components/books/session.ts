'use client'

// What the reader does beside showing pages: it asks whether the book may still be seen, and saves the last page
import { useCallback, useEffect, useRef } from 'react'
import { failureOf, pageAddress, type PageFailure } from './page-store'

export const SAVE_AFTER_MS = 2000
// The other tab needs a moment to end the session
export const AFTER_LOGOUT_MS = 1000
/** A login or a logout tells the other tabs on this channel. Only the word: never who it was */
export const SESSION_CHANNEL = 'session'

export function tellOtherTabs(news: 'login' | 'logout'): void {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(SESSION_CHANNEL)
  channel.postMessage(news)
  channel.close()
}

/** A refusal that ends the reading. A lost connection or a storage that fails does not */
export type End = Exclude<PageFailure, 'network' | 'storage'>
export const isEnd = (failure: PageFailure): failure is End => failure !== 'network' && failure !== 'storage'

/** Null: the user may still see the page, or nobody can tell now */
async function checkAccess(fileId: string, page: number): Promise<End | null> {
  const ask = async (method: 'HEAD' | 'GET') => {
    const response = await fetch(pageAddress(fileId, page), { method, cache: 'no-store' })
    return failureOf(response)
  }
  try {
    let failure = await ask('HEAD')
    // HEAD has no text that says why. A refused GET has only the reason, and no page
    if (failure === 'forbidden') failure = await ask('GET')
    return failure && isEnd(failure) ? failure : null
  } catch {
    return null
  }
}

/** Runs after a login or a logout in another tab. Twice, because a slow logout can end after the first time */
export function useSessionMessage(run: (news: unknown) => void): void {
  const latest = useRef(run)
  useEffect(() => { latest.current = run })

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(SESSION_CHANNEL)
    let timers: ReturnType<typeof setTimeout>[] = []
    channel.onmessage = ({ data }) => {
      timers.forEach(clearTimeout)
      timers = [AFTER_LOGOUT_MS, 5 * AFTER_LOGOUT_MS].map((wait) => setTimeout(() => latest.current(data), wait))
    }
    return () => {
      timers.forEach(clearTimeout)
      channel.close()
    }
  }, [])
}

export const useAfterLogout = (run: () => void): void =>
  useSessionMessage((news) => { if (news === 'logout') run() })

/** Asks again when the reader may show a page that the user may not see any more (design 8.4) */
export function useAccessCheck(fileId: string, page: number, onEnd: (end: End) => void) {
  const latest = useRef({ page, onEnd })
  useEffect(() => {
    latest.current = { page, onEnd }
  })

  const check = useCallback(
    () => void checkAccess(fileId, latest.current.page).then((end) => end && latest.current.onEnd(end)),
    [fileId]
  )
  useAfterLogout(check)

  useEffect(() => {
    // Back from the memory of the browser
    const shown = (event: PageTransitionEvent) => event.persisted && check()
    const visible = () => document.visibilityState === 'visible' && check()
    window.addEventListener('pageshow', shown)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener('pageshow', shown)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [check])
}

/** Two seconds after a page is shown, and when the page of the site is left. A failure is silent (design 8.3) */
export function useSavedPosition(editionId: string | undefined, fileId: string, page: number | null) {
  useEffect(() => {
    if (!editionId || page === null) return
    let sent = false
    const send = () => {
      if (sent) return
      sent = true
      void fetch(`/api/books/editions/${editionId}/position`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileId, page }),
        keepalive: true,
      }).catch(() => {})
    }
    const timer = setTimeout(send, SAVE_AFTER_MS)
    window.addEventListener('pagehide', send)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', send)
    }
  }, [editionId, fileId, page])
}
