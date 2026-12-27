// Without an import, because src/instrumentation.ts and src/lib/security/log-error.ts use it

const COUNT = 10
const WINDOW_MS = 15 * 60 * 1000

// One for the start of the server, the pages and the routes, which Next.js builds apart from each other
const shared = globalThis as typeof globalThis & { lastErrors?: number[] }

/** Notes when an unexpected error happened, for the alarm "server errors". Only the time of the last ten */
export function countError(): void {
  const times = (shared.lastErrors ??= [])
  times.push(Date.now())
  if (times.length > COUNT) times.shift()
}

/** Since when there were ten errors within 15 minutes, or null */
export function manyErrorsSince(now: Date): Date | null {
  const times = shared.lastErrors ?? []
  return times.length === COUNT && times[0] > now.getTime() - WINDOW_MS ? new Date(times[COUNT - 1]) : null
}
