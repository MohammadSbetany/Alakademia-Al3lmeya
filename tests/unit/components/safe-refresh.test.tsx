// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RunningExam } from '@/components/exam-taking/RunningExam'
import { useFreshPage } from '@/components/exam-taking/use-fresh-page'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const router = { refresh: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router }))

const probe = vi.fn()
let online = true
beforeEach(() => {
  vi.useFakeTimers()
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  router.refresh.mockReset()
  probe.mockReset().mockResolvedValue({ ok: true })
  vi.stubGlobal('fetch', probe)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const wake = () => act(async () => { fireEvent(document, new Event('visibilitychange')) })
const connect = () => act(async () => { online = true; fireEvent(window, new Event('online')) })

let pages = 0
function Page() {
  useFreshPage(`page ${pages}`)
  return null
}
const showPage = () => { pages += 1; return render(<Page />) }

describe('a page that wakes up (use-fresh-page)', () => {
  it('asks for a small file without a cache, and then loads the data', async () => {
    showPage()
    await wake()
    await wait(0)
    expect(probe.mock.calls).toEqual([['/images/logo.svg', expect.objectContaining({ method: 'HEAD', cache: 'no-store' })]])
    expect(router.refresh).toHaveBeenCalledTimes(1)
  })

  it('sends nothing without a connection, and loads when it is back', async () => {
    online = false
    showPage()
    await wake()
    await wait(60_000)
    expect(probe).not.toHaveBeenCalled()
    await connect()
    expect(router.refresh).toHaveBeenCalledTimes(1)
  })

  it('asks seldom and one at a time while the site does not answer', async () => {
    probe.mockRejectedValue(new TypeError('Failed to fetch'))
    showPage()
    for (let i = 0; i < 30; i++) await wake()
    expect(probe).toHaveBeenCalledTimes(1)
    await wait(60_000)
    // After 2, 4, 8 and then every 10 seconds
    expect(probe.mock.calls.length).toBeLessThanOrEqual(9)
    expect(router.refresh).not.toHaveBeenCalled()
    probe.mockResolvedValue({ ok: true })
    await wait(10_000)
    expect(router.refresh).toHaveBeenCalledTimes(1)
    const asked = probe.mock.calls.length
    await wait(60_000)
    expect(probe).toHaveBeenCalledTimes(asked)
  })

  it('does not count an answer with an error, and stops when the page is left', async () => {
    probe.mockResolvedValue({ ok: false })
    const page = showPage()
    await wake()
    await wait(2_000)
    expect(router.refresh).not.toHaveBeenCalled()
    page.unmount()
    const asked = probe.mock.calls.length
    await wait(60_000)
    expect(probe).toHaveBeenCalledTimes(asked)
  })
})

describe('a running exam whose time is over (RunningExam)', () => {
  it('loads the page later, when the site did not answer at first', async () => {
    probe.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    render(<RunningExam title="exam" href="/x" left={2} now="running" />)
    await wait(3_000)
    expect(probe).toHaveBeenCalledTimes(1)
    expect(router.refresh).not.toHaveBeenCalled()
    await wait(2_000)
    expect(router.refresh).toHaveBeenCalledTimes(1)
  })
})
