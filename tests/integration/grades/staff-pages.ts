import { vi } from 'vitest'

// The browser of the grade pages: its requests go to the real route, with the cookies of next-mocks

export const HOST = 'academy.test'
type Route = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>
export type Sent = { id: string; body: Record<string, unknown> }

/** `route` answers every fetch of the page. `offline` loses the next request before it arrives */
export function browserFetch(route: Route) {
  const sent: Sent[] = []
  const state = { offline: false }
  const running: Promise<unknown>[] = []
  /** Until every request has its answer, and the page has read it */
  async function idle() {
    for (let seen = -1; seen !== running.length; ) {
      seen = running.length
      await Promise.allSettled(running)
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
  }
  const answer = async (url: string, init: RequestInit) => {
    if (state.offline) {
      state.offline = false
      throw new TypeError('offline')
    }
    const id = url.split('/')[3]
    const body = String(init.body)
    sent.push({ id, body: JSON.parse(body) })
    const headers = { host: HOST, origin: `https://${HOST}`, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) }
    return route(new Request(`https://${HOST}${url}`, { method: 'POST', headers, body }), { params: Promise.resolve({ id }) })
  }
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    // The question to the site before a form loads the page again
    if (init.method === 'HEAD') return Promise.resolve(new Response())
    const response = answer(url, init)
    running.push(response)
    return response
  })
  return { sent, state, idle }
}
