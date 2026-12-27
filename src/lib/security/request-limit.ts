export const MINUTE = 60_000
const MAX_KEYS = 100_000

// Only the proxy counts, so they need not be shared with the pages
const windows = new Map<number, { index: number; counts: Map<string, number> }>()

/**
 * Counts one request in the window of `now`. False: `max` were already answered in it. A refused request is not counted.
 * In the memory of this server, because it protects the database. At the end of a window the whole list is replaced,
 * so nobody has to clean it. When it is full, new keys are answered without counting: no exam stops because of it.
 */
export function countRequest(key: string, max: number, now: number, windowMs = MINUTE): boolean {
  const index = Math.floor(now / windowMs)
  let current = windows.get(windowMs)
  if (current?.index !== index) windows.set(windowMs, (current = { index, counts: new Map() }))
  const count = current.counts.get(key) ?? 0
  if (count >= max) return false
  if (count > 0 || current.counts.size < MAX_KEYS) current.counts.set(key, count + 1)
  return true
}

/** For Retry-After: the whole seconds until the next window, at least 1 */
export const secondsLeft = (now: number, windowMs: number): number => Math.ceil((windowMs - (now % windowMs)) / 1000)
