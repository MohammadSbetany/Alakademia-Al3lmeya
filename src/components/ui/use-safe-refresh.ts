import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'

/** A small static file that the proxy skips, so asking for it renders nothing */
const PROBE = '/images/logo.svg'
const LIMIT = 5_000
const WAITS = [2_000, 4_000, 8_000, 10_000]

/** One question at a time, also when several parts of a page ask */
let asking: Promise<boolean> | null = null
function reachable(): Promise<boolean> {
  asking ??= fetch(PROBE, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(LIMIT) })
    .then((response) => response.ok, () => false)
    .finally(() => { asking = null })
  return asking
}

/**
 * router.refresh() for pages with typed input. Without an answer from the site, Next.js would open the error page of the
 * browser, and the input would be gone. So the site is asked first. A refresh that cannot happen now happens later.
 * The second value: the refresh runs. Call this before the effects that use it.
 */
export function useSafeRefresh(): [() => void, boolean] {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const ask = useRef(() => {})
  const latest = useRef(router)

  useEffect(() => {
    latest.current = router
  })

  useEffect(() => {
    let wanted = false
    let busy = false
    let left = false
    let failures = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    async function attempt() {
      clearTimeout(timer)
      timer = undefined
      // Without a connection nothing is sent: the `online` event comes
      if (!wanted || busy || !navigator.onLine) return
      busy = true
      const answered = await reachable()
      busy = false
      if (left) return
      if (!answered) {
        timer = setTimeout(attempt, WAITS[Math.min(failures++, WAITS.length - 1)])
        return
      }
      wanted = false
      failures = 0
      startRefresh(() => latest.current.refresh())
    }

    ask.current = () => {
      wanted = true
      if (!timer) void attempt() // Else it waits already
    }
    const online = () => void attempt()
    window.addEventListener('online', online)
    return () => {
      left = true
      clearTimeout(timer)
      window.removeEventListener('online', online)
    }
  }, [])

  return [useCallback(() => ask.current(), []), refreshing]
}
