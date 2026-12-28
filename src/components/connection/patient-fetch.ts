// The requests of Next.js itself: pages and Server Actions. Its router has no time limit and no second try. When a page does
// not arrive, it opens the address in the browser, so without a connection the site is gone, with everything that was typed.
// And an action without an answer would keep its button busy for ever.
import type { MessageKey } from '@/lib/i18n'

/** The site ends every change after about 15 seconds. The rest is for the way there and back */
const ACTION_LIMIT = 30_000
/** For the beginning of a page. A new try may be faster than a connection that has died */
const PAGE_LIMIT = 20_000
/** From the beginning of an answer to its end */
const BODY_LIMIT = 45_000
const WAITS = [1_000, 2_000, 4_000, 8_000]

/** The name of the error of an action that was sent, but had no answer: it may have been done */
const LOST = 'LostAnswer'
/** Of an action that did not leave the device */
const OFFLINE = 'Offline'
const nameOf = (error: unknown) => (error instanceof Error ? error.name : '')
export const isLostAnswer = (error: unknown): boolean => nameOf(error) === LOST

/** The text for an action that threw. `lost`: for an answer that did not arrive, when the action changes something */
export function failureKey(error: unknown, lost: MessageKey = 'connection.noAnswer'): MessageKey {
  if (isLostAnswer(error)) return lost
  return nameOf(error) === OFFLINE ? 'connection.noAnswer' : 'auth.busy'
}

/** Another page was asked for, so nobody waits for the earlier one */
let asked = 0
export const pageAsked = () => { asked++ }

type Fetch = typeof fetch

/** `limit`: until the beginning of the answer. An abort after the end of the answer does nothing */
async function limited(send: Fetch, input: Parameters<Fetch>[0], init: RequestInit, limit: number): Promise<Response> {
  const stop = new AbortController()
  init.signal?.addEventListener('abort', () => stop.abort(init.signal!.reason))
  const late = () => stop.abort(new DOMException('No answer', 'TimeoutError'))
  let timer = setTimeout(late, limit)
  try {
    const response = await send(input, { ...init, signal: stop.signal })
    clearTimeout(timer)
    timer = setTimeout(late, BODY_LIMIT)
    return response
  } catch (error) {
    clearTimeout(timer)
    throw error
  }
}

/** Until the time is over or the connection is back */
const pause = (time: number) =>
  new Promise<void>((resolve) => {
    const end = () => {
      clearTimeout(timer)
      window.removeEventListener('online', end)
      resolve()
    }
    const timer = setTimeout(end, time)
    window.addEventListener('online', end)
  })

/** A page changes nothing, so it is asked for again until it is here. The open page stays as it is, and WaitSign says why */
async function getPage(send: Fetch, input: Parameters<Fetch>[0], init: RequestInit): Promise<Response> {
  const mine = asked
  for (let tries = 0; ; tries++) {
    try {
      return await limited(send, input, init, PAGE_LIMIT)
    } catch (error) {
      if (init.signal?.aborted) throw error
    }
    await pause(WAITS[Math.min(tries, WAITS.length - 1)])
    // An error would make Next.js open the old page in the browser
    if (mine !== asked) return new Promise<never>(() => {})
  }
}

function noAnswer(name: string, cause?: unknown): Error {
  const failure = new Error('A Server Action got no answer', { cause })
  failure.name = name
  return failure
}

/** The connection can also break in the middle of an answer. The action was done then, so it is lost too */
function withLostEnd(response: Response): Response {
  const body = response.body?.getReader()
  if (!body) return response
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await body.read()
        if (done) controller.close()
        else controller.enqueue(value)
      } catch (error) {
        controller.error(noAnswer(LOST, error))
      }
    },
    cancel: (reason) => body.cancel(reason),
  })
  return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers })
}

/** Never sent twice by itself: without an answer nobody knows whether it was done. The person decides */
async function runAction(send: Fetch, input: Parameters<Fetch>[0], init: RequestInit): Promise<Response> {
  const offline = !navigator.onLine // Then it certainly does not leave the device
  let response: Response
  try {
    response = await limited(send, input, init, ACTION_LIMIT)
  } catch (error) {
    throw noAnswer(offline ? OFFLINE : LOST, error)
  }
  // The server in front of the site gave up, and the site may still have saved. An error of the site itself is text/x-component
  const isOfSite = response.headers.get('content-type')?.startsWith('text/x-component')
  if (response.status >= 500 && !isOfSite) throw noAnswer(LOST)
  return withLostEnd(response)
}

/** Every other request goes through untouched: those of the site have limits of their own */
export function patientFetch(send: Fetch): Fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers)
    if (init && init.method === 'POST' && headers.has('next-action')) return runAction(send, input, init)
    // Nobody waits for a page that is loaded in advance
    if (init && headers.has('rsc') && !headers.has('next-router-prefetch')) return getPage(send, input, init)
    return send(input, init)
  }
}
