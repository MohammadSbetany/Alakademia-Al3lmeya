// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { failureKey, isLostAnswer, pageAsked, patientFetch } from '@/components/connection/patient-fetch'

const send = vi.fn<typeof fetch>()
const ask = patientFetch(send)
const later = (time: number) => vi.advanceTimersByTimeAsync(time)

/** A connection that swallows everything: it ends only by the signal */
const never: typeof fetch = (_, init) =>
  new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)))
const broken: typeof fetch = () => Promise.reject(new TypeError('Failed to fetch'))

const action = () => ask('/admin', { method: 'POST', headers: { 'next-action': 'a1' }, body: 'x' })
const page = () => ask('/student', { headers: { rsc: '1' } })
/** How it ended, or undefined while it runs */
function watch<T>(promise: Promise<T>) {
  const seen: { value?: T; error?: unknown } = {}
  promise.then((value) => (seen.value = value), (error: unknown) => (seen.error = error))
  return seen
}

beforeEach(() => {
  vi.useFakeTimers()
  send.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a Server Action', () => {
  it('is sent once, and ends after 30 seconds without an answer', async () => {
    send.mockImplementation(never)
    const seen = watch(action())
    await later(29_000)
    expect(seen).toEqual({})
    await later(1_500)
    expect(failureKey(seen.error, 'connection.maybeSaved')).toBe('connection.maybeSaved')
    await later(120_000)
    expect(send).toHaveBeenCalledOnce()
  })

  it('is never sent again by itself when the connection breaks', async () => {
    send.mockImplementation(broken)
    const seen = watch(action())
    await later(120_000)
    expect(isLostAnswer(seen.error)).toBe(true)
    expect(send).toHaveBeenCalledOnce()
  })

  it('certainly did not run without a connection, so its answer is not lost', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    send.mockImplementation(broken)
    const seen = watch(action())
    await later(0)
    expect(isLostAnswer(seen.error)).toBe(false)
    expect(failureKey(seen.error, 'connection.maybeSaved')).toBe('connection.noAnswer')
  })

  it('is lost when the answer breaks off in the middle, because it was done', async () => {
    const body = new ReadableStream({
      start: (controller) => controller.enqueue(new TextEncoder().encode('0:{"a":')),
      pull: (controller) => controller.error(new TypeError('network error')),
    })
    send.mockResolvedValue(new Response(body, { headers: { 'content-type': 'text/x-component', 'x-action-redirect': '/a;push' } }))
    const response = await action()
    expect(response.headers.get('x-action-redirect')).toBe('/a;push')
    expect(isLostAnswer(await response.text().catch((error: unknown) => error))).toBe(true)
  })

  it('is lost when the server in front of the site gives up, and not when the site refuses it', async () => {
    send.mockResolvedValue(new Response('<html>', { status: 504, headers: { 'content-type': 'text/html' } }))
    expect(isLostAnswer(await action().catch((error: unknown) => error))).toBe(true)
    for (const [status, type] of [[429, 'text/plain'], [500, 'text/x-component']] as const) {
      send.mockResolvedValue(new Response('x', { status, headers: { 'content-type': type } }))
      const response = await action()
      expect([response.status, await response.text()]).toEqual([status, 'x'])
    }
  })

  it('has the text of a busy site when an answer came', () => {
    expect(failureKey(new Error('An unexpected response was received from the server.'))).toBe('auth.busy')
  })
})

describe('a page', () => {
  it('is asked for again until it is here', async () => {
    const answer = new Response('page')
    send.mockImplementationOnce(broken).mockImplementationOnce(never).mockResolvedValue(answer)
    const seen = watch(page())
    await later(1_000)
    expect(send).toHaveBeenCalledTimes(2)
    await later(20_000 + 2_000)
    expect(send).toHaveBeenCalledTimes(3)
    expect(seen.value).toBe(answer)
  })

  it('is asked for at once when the connection is back', async () => {
    send.mockImplementation(broken)
    void page()
    await later(1_000 + 2_000 + 4_000 + 10)
    expect(send).toHaveBeenCalledTimes(4)
    window.dispatchEvent(new Event('online'))
    await later(0)
    expect(send).toHaveBeenCalledTimes(5)
  })

  it('is given up without an error when another page was asked for', async () => {
    send.mockImplementation(broken)
    const seen = watch(page())
    await later(10)
    pageAsked()
    await later(120_000)
    expect(send).toHaveBeenCalledOnce()
    expect(seen).toEqual({})
  })
})

it('leaves every other request alone', async () => {
  const answer = new Response('x')
  send.mockResolvedValue(answer)
  const save = { method: 'POST', body: '{}' }
  const ahead = { headers: { rsc: '1', 'next-router-prefetch': '1' } }
  await expect(ask('/api/save', save)).resolves.toBe(answer)
  await expect(ask('/student', ahead)).resolves.toBe(answer)
  expect(send.mock.calls).toEqual([['/api/save', save], ['/student', ahead]])
})
