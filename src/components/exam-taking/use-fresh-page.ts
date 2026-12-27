import { useEffect } from 'react'
import { useSafeRefresh } from '@/components/ui/use-safe-refresh'

const shown = new Set<string>()

/**
 * Loads the data again when the page can be old: after the back button, which brings the page as it was, and after
 * a long sleep of the phone. `madeAt`: the time of the server when it made the page. Only one component of a page may
 * use the same value
 */
export function useFreshPage(madeAt: string): void {
  const [refresh] = useSafeRefresh()
  useEffect(() => {
    if (shown.has(madeAt)) refresh()
    shown.add(madeAt)
  }, [madeAt, refresh])

  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', visible)
    return () => document.removeEventListener('visibilitychange', visible)
  }, [refresh])
}
