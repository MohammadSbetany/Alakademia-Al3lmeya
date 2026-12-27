// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LogoutButton } from '@/components/layout/LogoutButton'
import { ReplacedNote, ResultsWatch } from '@/components/ready-results/ResultsWatch'
import { messages } from '@/lib/i18n'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => {
  const router = { refresh }
  return { useRouter: () => router }
})
const browser = vi.hoisted(() => ({ replacePage: vi.fn(), reloadPage: vi.fn() }))
vi.mock('@/components/books/navigate', () => browser)
vi.mock('@/app/actions/auth', () => ({ logoutUser: () => {} }))

let requests: { url: string; answer: (response: Response | Error) => Promise<void> }[]
let visibility: string
let count = 0
/** No test knows the marks of another one */
let marks: Record<string, string>

beforeEach(() => {
  vi.useFakeTimers()
  requests = []
  visibility = 'visible'
  marks = { a: `a${(count += 1)}`, b: 'b' }
  for (const spy of [refresh, browser.replacePage, browser.reloadPage]) spy.mockReset()
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  vi.stubGlobal('fetch', (url: string) => new Promise((resolve, reject) => {
    const answer = (response: Response | Error) => act(async () => { if (response instanceof Error) reject(response); else resolve(response) })
    requests.push({ url, answer })
  }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const names = 'the names and answers'
const watch = (classId?: string) => <ResultsWatch marks={marks} classId={classId}><p>{names}</p></ResultsWatch>
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const comeBack = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
const answered = (now: Record<string, string>) => Response.json(now)
const redirected = (to: string) =>
  Object.defineProperties(new Response('<html>'), { redirected: { value: true }, url: { value: `http://localhost${to}` } })

it('asks every 30 seconds, but only while the page is visible', async () => {
  render(watch('c'))
  expect(requests).toEqual([])
  await wait(30_000)
  expect(requests.map(({ url }) => url)).toEqual(['/api/ready-results/marks?exam=a&exam=b&class=c'])
  await requests[0].answer(answered(marks))
  visibility = 'hidden'
  await wait(120_000)
  expect(requests).toHaveLength(1)
  visibility = 'visible'
  await comeBack()
  expect(requests).toHaveLength(2)
  await requests[1].answer(answered(marks))
  expect(refresh).not.toHaveBeenCalled()
  cleanup()
  await wait(120_000)
  expect(requests).toHaveLength(2)
})

it.each([
  ['a mark is different', () => ({ ...marks, b: 'new' })],
  ['an exam is not ready any more', () => ({ a: marks.a })],
])('loads the page again when %s', async (_, now) => {
  render(watch())
  await comeBack()
  await requests[0].answer(answered(now()))
  expect(refresh).toHaveBeenCalledTimes(1)
})

it.each([
  ['there is no connection', () => new TypeError('offline')],
  ['the server fails', () => new Response(null, { status: 500 })],
  ['the answer is broken', () => new Response('<html>')],
])('changes nothing when %s, and asks again later', async (_, answer) => {
  render(watch())
  await comeBack()
  await requests[0].answer(answer())
  expect([refresh.mock.calls, browser.replacePage.mock.calls]).toEqual([[], []])
  expect(screen.queryByText(names)).not.toBeNull()
  await wait(30_000)
  expect(requests).toHaveLength(2)
})

it.each(['/login?expired=1', '/403'])('shows nothing any more when the answer is %s', async (to) => {
  render(watch())
  await comeBack()
  await requests[0].answer(redirected(to))
  expect(screen.queryByText(names)).toBeNull()
  expect(browser.replacePage.mock.calls).toEqual([[`http://localhost${to}`]])
})

it('asks after a logout in another tab, also when another request is still open', async () => {
  vi.useRealTimers() // The channel of the browser has its own time
  render(watch())
  await comeBack()
  render(<LogoutButton />)
  await act(async () => { fireEvent.submit(document.querySelector('form')!) })
  await act(async () => { await new Promise((done) => setTimeout(done, 1300)) })
  expect(requests).toHaveLength(1)
  await requests[0].answer(answered(marks)) // From before the logout
  expect(requests).toHaveLength(2)
  await requests[1].answer(redirected('/login'))
  expect(screen.queryByText(names)).toBeNull()
})

it('leaves nothing in the memory of the browser for the back button', () => {
  render(watch())
  window.dispatchEvent(new Event('pagehide'))
  expect(screen.queryByText(names)).toBeNull()
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
  expect(browser.reloadPage).not.toHaveBeenCalled()
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
  expect(browser.reloadPage).toHaveBeenCalledTimes(1)
})

it('asks at once when the site shows a page again that it had before', async () => {
  const view = render(watch())
  expect(requests).toHaveLength(0)
  // Replaced while it was open, so this is what the back button brings
  marks = { ...marks, b: 'new' }
  view.rerender(watch())
  expect(requests).toHaveLength(0)
  cleanup()
  render(watch())
  expect(requests).toHaveLength(1)
})

it('says that something was replaced, only then (5.3)', () => {
  const view = render(<ReplacedNote mark="one" />)
  const status = screen.getByRole('status')
  expect(status.textContent).toBe('')
  view.rerender(<ReplacedNote mark="two" />)
  expect(screen.getByRole('status')).toBe(status)
  expect(status.textContent).toBe(messages.readyResults.replaced)
})
