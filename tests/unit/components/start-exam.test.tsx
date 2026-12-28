// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { StartExam, type IntroQuestion } from '@/components/exam-taking/StartExam'
import { fillText, formatTime, messages } from '@/lib/i18n'
import { fakeServer, type Request } from '../exam-taking/fake-server'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const router = { refresh: vi.fn(), push: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router }))
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})

const t = messages.examTaking
const i = messages.examIntroAnswers
const NOW = Date.parse('2026-12-27T09:00:00Z')
const inMinutes = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString()
const open: IntroQuestion = { id: 'o', type: 'OPEN', text: 'Which book?', boxes: [], required: true }
const boxes: IntroQuestion = { id: 'b', type: 'CHECKBOXES', text: 'What did you read?', boxes: ['One', 'Two'], required: true }
const free: IntroQuestion = { id: 'f', type: 'OPEN', text: 'Anything else?', boxes: [], required: false }

type Props = ComponentProps<typeof StartExam>
const props: Props = {
  examId: 'exam', now: inMinutes(0), startsAt: inMinutes(-10), endsAt: inMinutes(120), minutes: 60,
  sessionEndsAt: inMinutes(600), canStart: true, waits: false, intro: [], replaces: false,
}

let requests: Request[]
beforeEach(() => {
  // The clock of the phone is an hour wrong. Only the time of the server counts
  vi.useFakeTimers({ now: NOW + 3_600_000 })
  router.refresh.mockReset()
  router.push.mockReset()
  requests = fakeServer()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

let pages = 0
/** Each page has a time of its own, a millisecond later than the last one */
const show = (more: Partial<Props> = {}) =>
  render(<StartExam {...props} now={new Date(NOW + (pages += 1)).toISOString()} {...more} />)
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const button = (name: string) => screen.queryByRole('button', { name })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/** In the dialog, the first button starts the exam */
const confirm = () => fireEvent.click(screen.getByRole('dialog').querySelector('button')!)
const answer = (body: object) => act(() => requests.at(-1)!.respond({ type: 'basic', json: async () => body }))
const alerts = () => screen.queryAllByRole('alert').map((element) => element.textContent)

describe('the start of an exam', () => {
  it('asks first, and starts only after the confirmation', async () => {
    show()
    expect(screen.getByText(t.rules)).toBeDefined()
    press(t.start)
    expect(screen.getByRole('dialog').textContent).toContain(t.confirmStart)
    expect(screen.queryByText(t.onlyNewCounts)).toBeNull()
    press(t.back)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(requests).toEqual([])

    press(t.start)
    confirm()
    confirm()
    expect(requests.map(({ path, body }) => ({ path, body }))).toEqual([{ path: '/api/exams/exam/attempt', body: { intro: [] } }])
    await answer({ success: true, data: { attemptId: 'a' } })
    expect(router.push).toHaveBeenCalledWith('/exams/exam/attempt')
  })

  it('says that only the new attempt counts', () => {
    show({ replaces: true })
    press(t.start)
    expect(screen.getByRole('dialog').textContent).toContain(t.onlyNewCounts)
  })

  it('tells about a short time, and counts it down', async () => {
    // getByText reads every space of the page as a plain one
    const time = formatTime(new Date(inMinutes(40))).replace('\u00A0', ' ')
    const text = (minutes: number) => fillText(t.lessTime, { time, minutes })
    show({ now: inMinutes(0), endsAt: inMinutes(40) })
    expect(screen.getByText(text(40))).toBeDefined()
    await wait(5 * 60_000)
    expect(screen.getByText(text(35))).toBeDefined()
  })

  it('tells when the login ends before the attempt could', () => {
    const { rerender } = show({ sessionEndsAt: inMinutes(59) })
    expect(screen.getByText(t.sessionTooShort)).toBeDefined()
    rerender(<StartExam {...props} sessionEndsAt={inMinutes(60)} />)
    expect(screen.queryByText(t.sessionTooShort)).toBeNull()
    // The end of the period comes first
    rerender(<StartExam {...props} endsAt={inMinutes(30)} sessionEndsAt={inMinutes(31)} />)
    expect(screen.queryByText(t.sessionTooShort)).toBeNull()
  })

  it('shows the button within 5 seconds after the start time, and asks the server until it agrees', async () => {
    const early = { canStart: false, waits: true, startsAt: inMinutes(10) }
    const { rerender } = show(early)
    await wait(10 * 60_000 - 1_000)
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(router.refresh).not.toHaveBeenCalled()
    await wait(5_000)
    expect(screen.getByRole('button').getAttribute('aria-busy')).toBe('true')
    expect(router.refresh).toHaveBeenCalledTimes(1)
    await wait(2_000)
    expect(router.refresh).toHaveBeenCalledTimes(2)

    rerender(<StartExam {...props} {...early} now={inMinutes(10.1)} canStart waits={false} />)
    router.refresh.mockReset()
    press(t.start)
    expect(screen.getByRole('dialog')).toBeDefined()
    await wait(60_000)
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it('asks for the new state at the end and when the page is seen again', async () => {
    show({ endsAt: inMinutes(1) })
    fireEvent(document, new Event('visibilitychange'))
    await wait(0)
    expect(router.refresh).toHaveBeenCalledTimes(1)
    await wait(62_000)
    expect(router.refresh).toHaveBeenCalledTimes(2)
  })

  it('keeps the page while the site does not answer, also when the phone says that it is online', async () => {
    let answers = false
    const routes = fetch
    vi.stubGlobal('fetch', vi.fn((path: string, init: RequestInit) =>
      init.method === 'HEAD' && !answers ? Promise.reject(new TypeError('Failed to fetch')) : routes(path, init)))
    show({ endsAt: inMinutes(1) })
    press(t.start)
    confirm()
    await act(() => requests[0].fail())
    fireEvent(document, new Event('visibilitychange'))
    await wait(62_000)
    expect(router.refresh).not.toHaveBeenCalled()
    answers = true
    await wait(10_000)
    expect(router.refresh).toHaveBeenCalled()
  })

  it('asks for the new state when the back button brings the old page', async () => {
    show({ now: inMinutes(-1) })
    expect(router.refresh).not.toHaveBeenCalled()
    cleanup()
    show({ now: inMinutes(-1) })
    await wait(0)
    expect(router.refresh).toHaveBeenCalledTimes(1)
  })

  it('keeps the text of a refused start, also when the exam is over', async () => {
    const { rerender } = show()
    press(t.start)
    confirm()
    await answer({ success: false, error: 'examTaking.notStarted', params: { date: 'D', time: 'T' } })
    expect(alerts()).toEqual([fillText(t.notStarted, { date: 'D', time: 'T' })])
    expect(router.refresh).toHaveBeenCalledTimes(1)
    press(t.start)
    confirm()
    await answer({ success: false, error: 'examTaking.over' })
    rerender(<StartExam {...props} canStart={false} />)
    expect(alerts()).toEqual([t.over])
    expect(button(t.start)).toBeNull()
  })

  it('looks for the attempt when the answer was lost, and goes to the login without a session', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { assign })
    show()
    press(t.start)
    confirm()
    await act(() => requests[0].fail())
    expect(alerts()).toEqual([messages.connection.noAnswer])
    expect(router.refresh).toHaveBeenCalledTimes(1)
    for (const response of [{ type: 'opaqueredirect' as const }, { json: async () => ({ success: false, error: 'auth.sessionExpired' }) }]) {
      cleanup()
      show()
      press(t.start)
      confirm()
      await act(() => requests.at(-1)!.respond(response))
      expect(assign).toHaveBeenLastCalledWith('/login?expired=1&exam=exam')
    }
  })
})

describe('the questions before the exam', () => {
  const start = () => { press(t.start); return screen.getByRole<HTMLTextAreaElement>('textbox', { name: /Which book/ }) }

  it('come after the button, and need the required answers', async () => {
    show({ intro: [open, boxes, free] })
    expect(screen.queryByText(open.text)).toBeNull()
    const field = start()
    expect(document.activeElement?.textContent).toBe(i.title)
    expect(screen.getByText(t.rules)).toBeDefined()

    fireEvent.click(screen.getByLabelText('Two'))
    press(i.continue)
    expect(alerts()).toEqual([i.missing]) // Beside the question
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field)
    expect(screen.getByLabelText<HTMLInputElement>('Two').checked).toBe(true)
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.change(field, { target: { value: 'Fiqh' } })
    expect(field.getAttribute('aria-invalid')).toBeNull()
    press(i.continue)
    expect(requests).toEqual([])
    confirm()
    expect(requests[0].body).toEqual({
      intro: [{ id: 'o', text: 'Fiqh', boxes: [] }, { id: 'b', text: null, boxes: [1] }, { id: 'f', text: '', boxes: [] }],
    })
  })

  it('stay filled after a refusal, also when admin changed one of them', async () => {
    const { rerender } = show({ intro: [open, free] })
    const field = start()
    fireEvent.change(field, { target: { value: 'Fiqh' } })
    press(i.continue)
    confirm()
    await answer({ success: false, error: 'examIntroAnswers.tooLong', refused: [{ id: 'o', error: 'examIntroAnswers.tooLong' }] })
    expect(alerts()).toEqual([i.tooLong])
    expect(document.activeElement).toBe(field)

    press(i.continue)
    confirm()
    await answer({ success: false, error: 'academics.staleData' })
    rerender(<StartExam {...props} intro={[open, boxes]} />)
    expect(field.value).toBe('Fiqh')
    expect(screen.getByRole('group', { name: /What did you read/ })).toBeDefined()
    expect(alerts()).toEqual([messages.academics.staleData])
  })

  it('appear when admin added them after the page was opened', async () => {
    const { rerender } = show()
    press(t.start)
    confirm()
    await answer({ success: false, error: 'academics.staleData' })
    rerender(<StartExam {...props} intro={[open]} />)
    expect(screen.getByRole('textbox')).toBeDefined()
    expect(button(i.continue)).toBeDefined()
  })
})
