import type { Outcome } from '@/lib/academics/change'

export const NO_ANSWER_AFTER = 20_000

/** Null: nobody knows whether it was saved */
export async function post<T>(url: string, body: unknown): Promise<Outcome<T> | null> {
  try {
    const response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      // Only requireAuth() redirects here, and fetch() would follow it to the HTML of the login page
      redirect: 'manual', signal: AbortSignal.timeout(NO_ANSWER_AFTER),
    })
    if (response.type === 'opaqueredirect') {
      location.assign('/login?expired=1')
      return null
    }
    if (!response.headers.get('content-type')?.startsWith('application/json')) return null
    return await response.json()
  } catch {
    return null // Offline, time over, or the answer broke off
  }
}
