import { vi } from 'vitest'
import type { AttemptState, Choice, Shown } from '@/lib/exams/attempts'

// Stands for the three routes of an attempt. A test decides when and how each request is answered

export type Request = {
  path: string
  body: { page: number; tag: string; submit: boolean; choices: Choice[] }
  /** The time of performance.now() */
  at: number
  answer: (data: AttemptState) => Promise<void>
  refuse: (error: string, status?: number) => Promise<void>
  fail: () => Promise<void>
  respond: (response: Partial<Response>) => Promise<void>
}

export const question = (id: string, more: Partial<Shown> = {}): Shown => ({
  id, text: `text ${id}`, points: '1', options: [1, 2, 3, 4].map((key) => ({ key, text: `${id}${key}` })),
  added: false, corrected: false, ...more,
})

export const running = (more: Partial<Extract<AttemptState, { state: 'RUNNING' }>> = {}): AttemptState =>
  ({ state: 'RUNNING', left: 60 * 60_000, endsAt: '2026-12-27T10:00:00.000Z', tag: 'T1', ...more })

const settle = async () => { await vi.advanceTimersByTimeAsync(0) }

export function fakeServer() {
  const requests: Request[] = []
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((limit) => {
    const control = new AbortController()
    setTimeout(() => control.abort(new DOMException('', 'TimeoutError')), limit)
    return control.signal
  })
  vi.stubGlobal('fetch', vi.fn((path: string, init: RequestInit) => new Promise<Partial<Response>>((resolve, reject) => {
    // The question before a refresh (useSafeRefresh): the site answers it, and it is none of the routes
    if (init.method === 'HEAD') return resolve({ ok: true })
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason))
    const respond = async (response: Partial<Response>) => { resolve(response); await settle() }
    const json = (body: unknown, status = 200) => respond({ ok: status < 300, status, type: 'basic', json: async () => structuredClone(body) })
    requests.push({
      path, body: JSON.parse(init.body as string), at: performance.now(), respond,
      answer: (data) => json({ success: true, data }),
      refuse: (error, status) => json({ success: false, error }, status),
      fail: async () => { reject(new TypeError('Failed to fetch')); await settle() },
    })
  })))
  return requests
}
