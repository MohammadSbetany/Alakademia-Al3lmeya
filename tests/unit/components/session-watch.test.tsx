// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_CHANNEL } from '@/components/books/session'
import { SessionWatch } from '@/components/layout/SessionWatch'
import { messages } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const browser = vi.hoisted(() => ({ replacePage: vi.fn() }))
vi.mock('@/components/books/navigate', () => browser)

const t = messages.session
type Answer = Response | Error
let requests: { url: string; answer: (response: Answer) => Promise<void> }[]
let count = 0
/** No test knows the page of another one */
let stamp: string

beforeEach(() => {
  vi.useFakeTimers()
  requests = []
  stamp = `page ${(count += 1)}`
  browser.replacePage.mockReset()
  listeners = new Set()
  vi.stubGlobal('BroadcastChannel', Channel)
  vi.stubGlobal('fetch', (url: string) => new Promise((resolve, reject) => {
    const answer = (response: Answer) => act(async () => { if (response instanceof Error) reject(response); else resolve(response) })
    requests.push({ url, answer })
  }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const redirected = (to: string) =>
  Object.defineProperties(new Response('<html>'), { redirected: { value: true }, url: { value: `http://localhost${to}` } })
const mine = () => Response.json({ user: 'me' })
const page = (key = stamp) => (
  <>
    <SessionWatch stamp={key} userId="me" />
    <input aria-label="notes" />
  </>
)
const open = async (key = stamp) => {
  const view = render(page(key))
  await wait(0)
  return view
}
const covered = () => 'covered' in document.documentElement.dataset
/** The router shows a page of its memory again */
const back = async () => {
  (await open()).unmount()
  return open()
}
/** Another tab. The real channel would answer between two of the timers */
let listeners: Set<{ onmessage: ((event: { data: unknown }) => void) | null }>
class Channel {
  onmessage = null
  constructor(readonly name: string) { if (name === SESSION_CHANNEL) listeners.add(this) }
  close() { listeners.delete(this) }
}
const news = (data: string) => act(async () => listeners.forEach((channel) => channel.onmessage?.({ data })))
const show = (persisted: boolean) => act(async () => {
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))
})

const UNCLEAR: [string, () => Answer][] = [
  ['no network', () => new TypeError('Failed to fetch')],
  ['the request limit', () => new Response('busy', { status: 429 })],
  ['an error of the server', () => new Response(null, { status: 503 })],
  ['another page', () => new Response('<html>')],
  ['a redirect to somewhere else', () => redirected('/other')],
]

describe('an open page', () => {
  it('asks nothing and hides nothing by itself', async () => {
    await open()
    await wait(600_000)
    expect(requests).toEqual([])
    expect(covered()).toBe(false)
  })

  it('goes to the login when its tab is shown again after the session ended', async () => {
    await open()
    fireEvent(document, new Event('visibilitychange'))
    expect(requests.map(({ url }) => url)).toEqual(['/api/session'])
    expect(covered()).toBe(false)
    await requests[0].answer(redirected('/login?expired=1'))
    expect(covered()).toBe(true)
    expect(browser.replacePage).toHaveBeenCalledExactlyOnceWith('/login?expired=1')
  })

  it('returns to its exam after the login', async () => {
    history.replaceState(null, '', '/exams/abc')
    await open()
    fireEvent(document, new Event('visibilitychange'))
    await requests[0].answer(redirected('/login'))
    history.replaceState(null, '', '/')
    expect(browser.replacePage).toHaveBeenCalledExactlyOnceWith('/login?expired=1&exam=abc')
  })

  it('goes to the start page when someone else is logged in now', async () => {
    await open()
    fireEvent(document, new Event('visibilitychange'))
    await requests[0].answer(Response.json({ user: 'other' }))
    expect(covered()).toBe(true)
    expect(browser.replacePage).toHaveBeenCalledExactlyOnceWith('/')
  })

  it.each(UNCLEAR)('stays with its unsaved work after %s, and asks again later', async (_case, answer) => {
    await open()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'typed' } })
    fireEvent(document, new Event('visibilitychange'))
    await requests[0].answer(answer())
    expect(covered()).toBe(false)
    expect(screen.queryByRole('status')).toBeNull()
    await wait(2000)
    expect(requests).toHaveLength(2)
    await requests[1].answer(mine())
    await wait(600_000)
    expect(requests).toHaveLength(2)
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('typed')
    expect(browser.replacePage).not.toHaveBeenCalled()
  })

  it('asks less and less often, and at once when the network is back', async () => {
    await open()
    fireEvent(document, new Event('visibilitychange'))
    for (const ms of [2000, 5000, 15_000, 60_000, 60_000]) {
      await requests.at(-1)!.answer(new TypeError('Failed to fetch'))
      const before = requests.length
      await wait(ms - 1)
      expect(requests).toHaveLength(before)
      await wait(1)
      expect(requests).toHaveLength(before + 1)
    }
    await requests.at(-1)!.answer(new TypeError('Failed to fetch'))
    const before = requests.length
    fireEvent(window, new Event('online'))
    expect(requests).toHaveLength(before + 1)
  })

  it.each(['logout', 'login'])('asks two times after a %s in another tab', async (word) => {
    await open()
    await news(word)
    await wait(1000)
    expect(requests).toHaveLength(1)
    await requests[0].answer(mine()) // The logout is slow, or has failed
    expect(covered()).toBe(false)
    await wait(4000)
    expect(requests).toHaveLength(2)
    await requests[1].answer(redirected('/login'))
    expect(browser.replacePage).toHaveBeenCalledExactlyOnceWith('/login?expired=1')
  })
})

describe('a page that comes back from the memory of the router', () => {
  it('is covered until the server says that it is still theirs', async () => {
    await back()
    expect(covered()).toBe(true)
    expect(requests).toHaveLength(1)
    await wait(499)
    expect(screen.queryByRole('status')).toBeNull()
    await wait(1)
    expect(screen.getByRole('status').textContent).toBe(t.checking)
    await requests[0].answer(mine())
    expect(covered()).toBe(false)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('stays covered and goes to the login when the session is over', async () => {
    await back()
    await requests[0].answer(redirected('/login'))
    expect(covered()).toBe(true)
    expect(browser.replacePage).toHaveBeenCalledExactlyOnceWith('/login?expired=1')
  })

  it.each(UNCLEAR)('stays covered after %s, with a button to ask again', async (_case, answer) => {
    await back()
    await requests[0].answer(answer())
    expect(covered()).toBe(true)
    expect(screen.getByText(t.unknown)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: t.retry }))
    expect(requests).toHaveLength(2)
    await requests[1].answer(mine())
    expect(covered()).toBe(false)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('does not cover the next page, and forgets the question', async () => {
    const view = await back()
    view.rerender(page(`${stamp} new`))
    expect(covered()).toBe(false)
    await requests[0].answer(redirected('/login'))
    expect(browser.replacePage).not.toHaveBeenCalled()
    expect(covered()).toBe(false)
  })

  it('listens only to the last question', async () => {
    await back()
    fireEvent(document, new Event('visibilitychange'))
    await requests[0].answer(mine())
    expect(covered()).toBe(true)
    await requests[1].answer(mine())
    expect(covered()).toBe(false)
  })
})

describe('a page that comes back from the memory of the browser', () => {
  it('was covered when it was left, and keeps what was typed', async () => {
    await open()
    await show(false) // The first load
    expect(requests).toEqual([])
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'typed' } })
    fireEvent(window, new Event('pagehide'))
    expect(covered()).toBe(true)
    await show(true)
    expect(requests).toHaveLength(1)
    await requests[0].answer(mine())
    expect(covered()).toBe(false)
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('typed')
  })

  it('goes to the login after a logout', async () => {
    await open()
    fireEvent(window, new Event('pagehide'))
    await show(true)
    await requests[0].answer(redirected('/login'))
    expect(browser.replacePage).toHaveBeenCalledExactlyOnceWith('/login?expired=1')
  })
})
