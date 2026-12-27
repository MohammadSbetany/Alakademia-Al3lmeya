import type { Outcome } from '@/lib/academics/change'

export const NO_ANSWER_AFTER = 20_000

/** Null: nobody knows whether it was saved */
export async function post<T>(url: string, body: unknown, limit = NO_ANSWER_AFTER): Promise<Outcome<T> | null> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // Only requireAuth() redirects here, and fetch() would follow it to the HTML of the login page
      redirect: 'manual',
      signal: AbortSignal.timeout(limit),
    })
    if (response.type === 'opaqueredirect') {
      location.assign('/login?expired=1')
      return null
    }
    if (response.status >= 500) return null // The error may have come after the saving
    const answer = await response.json()
    return typeof answer?.success === 'boolean' ? answer : null
  } catch {
    return null // Offline, time over, no JSON, or the answer broke off
  }
}
