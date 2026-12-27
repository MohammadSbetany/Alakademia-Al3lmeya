import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

const shown = new Set<string>()

/**
 * Loads the data again when the page can be old: after the back button, which brings the page as it was, and after
 * a long sleep of the phone. `madeAt`: the time of the server when it made the page
 */
export function useFreshPage(madeAt: string): void {
  const router = useRouter()
  useEffect(() => {
    if (shown.has(madeAt)) router.refresh()
    shown.add(madeAt)
  }, [madeAt, router])

  useEffect(() => {
    // A phone that wakes up without a connection keeps the page: a refresh would show the error page of the browser
    const visible = () => { if (document.visibilityState === 'visible' && navigator.onLine) router.refresh() }
    document.addEventListener('visibilitychange', visible)
    return () => document.removeEventListener('visibilitychange', visible)
  }, [router])
}
